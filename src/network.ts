import { DebugBundle } from "./index.js";
import { sanitizeHeaders } from "./redaction.js";
import type { DebugBundleClient, DebugBundleConfig, DebugBundleNetworkFilter } from "./types.js";

const TRACE_HEADER = "X-DebugBundle-Trace-Id";
const TRACE_HEADER_LOWER = TRACE_HEADER.toLowerCase();
let fetchRestore: (() => void) | null = null;
let xhrRestore: (() => void) | null = null;
let inInstrumentedFetchDepth = 0;
const activeFetchTraceCounts = new Map<string, number>();

export interface NetworkInstrumentationOptions {
  client?: DebugBundleClient;
  tracePropagationTargets?: string[];
  captureNetwork?: boolean;
  networkFilter?: DebugBundleNetworkFilter;
  headerAllowlist?: string[];
  redactFields?: string[];
}

export function instrumentDebugBundleNetwork(options: NetworkInstrumentationOptions = {}): () => void {
  const client = options.client ?? DebugBundle;
  const fetchTarget = globalThis as typeof globalThis & { fetch?: typeof fetch; XMLHttpRequest?: typeof XMLHttpRequest };
  if (fetchTarget.fetch && !fetchRestore) {
    const originalFetch = fetchTarget.fetch.bind(globalThis);
    fetchTarget.fetch = createInstrumentedFetch(originalFetch, client, options) as typeof fetch;
    fetchRestore = () => {
      fetchTarget.fetch = originalFetch;
      fetchRestore = null;
    };
  }
  if (fetchTarget.XMLHttpRequest && !xhrRestore) {
    const restoreXhr = instrumentXMLHttpRequest(fetchTarget.XMLHttpRequest, client, options);
    xhrRestore = () => {
      restoreXhr();
      xhrRestore = null;
    };
  }
  return () => {
    fetchRestore?.();
    xhrRestore?.();
  };
}

export function createInstrumentedFetch(
  originalFetch: typeof fetch,
  client: Pick<DebugBundleClient, "captureRequest">,
  options: NetworkInstrumentationOptions
): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const startedAt = Date.now();
    const url = requestUrl(input);
    const method = requestMethod(input, init);
    const injectAllowed = shouldInjectTrace(url, options.tracePropagationTargets ?? []);
    const existingTrace = injectAllowed ? existingTraceHeader(input, init) : null;
    const traceId = injectAllowed ? existingTrace ?? generateTraceId() : null;
    const nextInit = traceId && !existingTrace ? withTraceHeader(input, init, traceId) : init;
    const capturedHeaders = headersToRecord(nextInit?.headers ?? requestInputHeaders(input));
    if (traceId) {
      activeFetchTraceCounts.set(traceId, (activeFetchTraceCounts.get(traceId) ?? 0) + 1);
    }
    inInstrumentedFetchDepth += 1;
    let responsePromise: Promise<Response>;
    try {
      responsePromise = originalFetch(input, nextInit);
    } catch (error) {
      inInstrumentedFetchDepth -= 1;
      releaseActiveFetchTrace(traceId);
      maybeCaptureNetwork(client, options, url, method, traceId, 0, Date.now() - startedAt, capturedHeaders);
      throw error;
    }
    inInstrumentedFetchDepth -= 1;
    try {
      const response = await responsePromise;
      maybeCaptureNetwork(client, options, url, method, traceId, response.status, Date.now() - startedAt, capturedHeaders);
      return response;
    } catch (error) {
      maybeCaptureNetwork(client, options, url, method, traceId, 0, Date.now() - startedAt, capturedHeaders);
      throw error;
    } finally {
      releaseActiveFetchTrace(traceId);
    }
  }) as typeof fetch;
}

export function shouldInjectTrace(url: string, targets: string[]): boolean {
  if (isRelativeUrl(url)) {
    return true;
  }
  return targets.some((target) => matchesTarget(url, target));
}

function releaseActiveFetchTrace(traceId: string | null): void {
  if (!traceId) {
    return;
  }
  const count = (activeFetchTraceCounts.get(traceId) ?? 0) - 1;
  if (count <= 0) {
    activeFetchTraceCounts.delete(traceId);
  } else {
    activeFetchTraceCounts.set(traceId, count);
  }
}

function instrumentXMLHttpRequest(
  OriginalXHR: typeof XMLHttpRequest,
  client: DebugBundleClient,
  options: NetworkInstrumentationOptions
): () => void {
  const proto = OriginalXHR.prototype as XMLHttpRequest & {
    __debugBundleWrapped?: boolean;
    __debugBundleUrl?: string;
    __debugBundleMethod?: string;
    __debugBundleStartedAt?: number;
    __debugBundleTraceId?: string | null;
    __debugBundleHasTraceHeader?: boolean;
    __debugBundleFromFetch?: boolean;
  };
  if (proto.__debugBundleWrapped) {
    return () => undefined;
  }
  const originalOpen = proto.open;
  const originalSend = proto.send;
  const originalSetRequestHeader = proto.setRequestHeader;
  proto.open = function open(method: string, url: string | URL) {
    try {
      this.__debugBundleMethod = method;
      this.__debugBundleUrl = String(url);
      this.__debugBundleTraceId = null;
      this.__debugBundleHasTraceHeader = false;
      this.__debugBundleFromFetch = inInstrumentedFetchDepth > 0;
    } catch {
      // SDK bookkeeping must never throw into host XHR calls.
    }
    return originalOpen.apply(this, arguments as unknown as Parameters<typeof originalOpen>);
  };
  proto.setRequestHeader = function setRequestHeader(name: string, value: string) {
    try {
      if (inInstrumentedFetchDepth > 0) {
        this.__debugBundleFromFetch = true;
      }
      if (String(name).toLowerCase() === TRACE_HEADER_LOWER) {
        const traceValue = String(value);
        this.__debugBundleHasTraceHeader = true;
        this.__debugBundleTraceId = traceValue;
        if (activeFetchTraceCounts.has(traceValue)) {
          this.__debugBundleFromFetch = true;
        }
      }
    } catch {
      // SDK header observation must never throw into host XHR calls.
    }
    return originalSetRequestHeader.apply(this, arguments as unknown as Parameters<typeof originalSetRequestHeader>);
  };
  proto.send = function send() {
    try {
      if (inInstrumentedFetchDepth > 0) {
        this.__debugBundleFromFetch = true;
      }
      if (!this.__debugBundleFromFetch) {
        const url = this.__debugBundleUrl ?? "";
        const traceId = this.__debugBundleHasTraceHeader
          ? this.__debugBundleTraceId ?? null
          : shouldInjectTrace(url, options.tracePropagationTargets ?? [])
            ? generateTraceId()
            : null;
        this.__debugBundleTraceId = traceId;
        this.__debugBundleStartedAt = Date.now();
        if (traceId && !this.__debugBundleHasTraceHeader) {
          try {
            originalSetRequestHeader.call(this, TRACE_HEADER, traceId);
          } catch {
            // Host XHR state errors during header injection must not block send().
          }
        }
        const onLoadEnd = () => {
          try {
            if (typeof this.removeEventListener === "function") {
              this.removeEventListener("loadend", onLoadEnd);
            }
          } catch {
            // Ignore host listener cleanup failures.
          }
          try {
            maybeCaptureNetwork(
              client,
              options,
              url,
              this.__debugBundleMethod ?? "GET",
              this.__debugBundleTraceId ?? null,
              this.status,
              Date.now() - (this.__debugBundleStartedAt ?? Date.now()),
              this.__debugBundleTraceId ? { [TRACE_HEADER]: this.__debugBundleTraceId } : {}
            );
          } catch {
            // SDK capture must never escape from XHR completion callbacks.
          }
        };
        if (typeof this.addEventListener === "function") {
          this.addEventListener("loadend", onLoadEnd, { once: true });
        }
      }
    } catch {
      // SDK instrumentation must never throw into host XHR send().
    }
    return originalSend.apply(this, arguments as unknown as Parameters<typeof originalSend>);
  };
  proto.__debugBundleWrapped = true;
  return () => {
    proto.open = originalOpen;
    proto.send = originalSend;
    proto.setRequestHeader = originalSetRequestHeader;
    proto.__debugBundleWrapped = false;
  };
}

function maybeCaptureNetwork(
  client: Pick<DebugBundleClient, "captureRequest">,
  options: NetworkInstrumentationOptions,
  url: string,
  method: string,
  traceId: string | null,
  statusCode: number,
  durationMillis: number,
  headers: Record<string, string>
): void {
  if (options.captureNetwork === false || !matchesNetworkFilter(url, statusCode, durationMillis, options.networkFilter)) {
    return;
  }
  const sanitizeOptions = options.redactFields ? { redactFields: options.redactFields } : {};
  client.captureRequest(
    {
      method,
      url,
      headers: sanitizeHeaders(headers, options.headerAllowlist, sanitizeOptions),
      ...(traceId ? { traceId } : {})
    },
    { statusCode, durationMillis },
    traceId ? { trace_id: traceId } : undefined
  );
}

function matchesNetworkFilter(url: string, statusCode: number, durationMillis: number, filter: DebugBundleNetworkFilter = {}): boolean {
  if (filter.urlDenylist?.some((entry) => url.includes(entry))) {
    return false;
  }
  if (filter.urlAllowlist && filter.urlAllowlist.length > 0 && !filter.urlAllowlist.some((entry) => url.includes(entry))) {
    return false;
  }
  if (filter.statusCodes && filter.statusCodes.length > 0 && !filter.statusCodes.includes(statusCode)) {
    return false;
  }
  if (filter.minResponseTime !== undefined && durationMillis < filter.minResponseTime) {
    return false;
  }
  return statusCode === 0 || statusCode >= 400 || filter.statusCodes !== undefined || filter.minResponseTime !== undefined;
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") {
    return input;
  }
  if (input instanceof URL) {
    return input.toString();
  }
  return "url" in input ? input.url : String(input);
}

function requestMethod(input: RequestInfo | URL, init?: RequestInit): string {
  if (init?.method) {
    return init.method.toUpperCase();
  }
  if (typeof input === "object" && "method" in input && typeof input.method === "string") {
    return input.method.toUpperCase();
  }
  return "GET";
}

function requestInputHeaders(input: RequestInfo | URL): HeadersInit | undefined {
  if (typeof Request !== "undefined" && input instanceof Request) {
    return input.headers;
  }
  if (typeof input === "object" && input !== null && "headers" in input) {
    return (input as { headers?: HeadersInit }).headers;
  }
  return undefined;
}

function withTraceHeader(input: RequestInfo | URL, init: RequestInit | undefined, traceId: string): RequestInit | undefined {
  try {
    const baseHeaders = init?.headers ?? requestInputHeaders(input);
    const headers = new Headers(baseHeaders);
    if (!headers.has(TRACE_HEADER)) {
      headers.set(TRACE_HEADER, traceId);
    }
    return { ...init, headers };
  } catch {
    return init;
  }
}

function existingTraceHeader(input: RequestInfo | URL, init?: RequestInit): string | null {
  try {
    const fromInit = init?.headers ? new Headers(init.headers).get(TRACE_HEADER) : null;
    if (fromInit) {
      return fromInit;
    }
    const inputHeaders = requestInputHeaders(input);
    if (inputHeaders) {
      return new Headers(inputHeaders).get(TRACE_HEADER);
    }
  } catch {
    return null;
  }
  return null;
}

function headersToRecord(headers: HeadersInit | undefined): Record<string, string> {
  const output: Record<string, string> = {};
  if (!headers) {
    return output;
  }
  try {
    new Headers(headers).forEach((value, key) => {
      output[key] = value;
    });
  } catch {
    return output;
  }
  return output;
}

function isRelativeUrl(url: string): boolean {
  return url.startsWith("/") && !url.startsWith("//");
}

function matchesTarget(url: string, target: string): boolean {
  if (!target || target.includes("*")) {
    return false;
  }
  try {
    const parsedUrl = new URL(url);
    const parsedTarget = new URL(target);
    return parsedUrl.origin === parsedTarget.origin && parsedUrl.pathname.startsWith(parsedTarget.pathname.replace(/\/$/, ""));
  } catch {
    return false;
  }
}

function generateTraceId(): string {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (marker) => {
    const random = Math.trunc(Math.random() * 16);
    const value = marker === "x" ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

export type { DebugBundleConfig };

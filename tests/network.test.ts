import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createInstrumentedFetch,
  instrumentDebugBundleNetwork,
  shouldInjectTrace
} from "../src/network.js";
import type { DebugBundleClient } from "../src/types.js";

describe("network instrumentation", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("injects trace IDs only into relative or configured first-party targets", () => {
    expect(shouldInjectTrace("/checkout", [])).toBe(true);
    expect(shouldInjectTrace("//cdn.example.com/checkout", [])).toBe(false);
    expect(shouldInjectTrace("https://api.example.com/v1/orders", ["https://api.example.com"])).toBe(true);
    expect(shouldInjectTrace("https://api.example.com/v1/orders", ["https://api.example.com/v1/"])).toBe(true);
    expect(shouldInjectTrace("https://third-party.example/pay", ["https://api.example.com"])).toBe(false);
    expect(shouldInjectTrace("not a URL", ["not a target"])).toBe(false);
    expect(shouldInjectTrace("https://api.example.com/v1/orders", [""])).toBe(false);
    expect(shouldInjectTrace("https://api.example.com/v1/orders", ["https://*.example.com"])).toBe(false);
  });

  it("preserves caller-provided trace IDs and captures failed first-party requests", async () => {
    const captureRequest = vi.fn();
    const client = { captureRequest } as unknown as DebugBundleClient;
    const originalFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(new Headers(init?.headers).get("X-DebugBundle-Trace-Id")).toBe("trace-1");
      return new Response("", { status: 503 });
    });
    const instrumented = createInstrumentedFetch(originalFetch as typeof fetch, client, {
      tracePropagationTargets: ["https://api.example.com"]
    });

    await instrumented("https://api.example.com/v1/orders", {
      headers: { "X-DebugBundle-Trace-Id": "trace-1", authorization: "secret" }
    });

    expect(captureRequest).toHaveBeenCalledTimes(1);
    expect(captureRequest.mock.calls[0]?.[0]).toMatchObject({
      method: "GET",
      traceId: "trace-1",
      headers: { "x-debugbundle-trace-id": "trace-1" }
    });
    expect(captureRequest.mock.calls[0]?.[1]).toMatchObject({ statusCode: 503 });
  });

  it("does not inject into third-party absolute URLs", async () => {
    const originalFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(new Headers(init?.headers).has("X-DebugBundle-Trace-Id")).toBe(false);
      return new Response("", { status: 200 });
    });
    const instrumented = createInstrumentedFetch(originalFetch as typeof fetch, { captureRequest: vi.fn() }, {
      tracePropagationTargets: ["https://api.example.com"]
    });

    await instrumented("https://analytics.example/collect");
  });

  it("captures rejected relative fetches with generated trace context and rethrows", async () => {
    vi.stubGlobal("crypto", {});
    vi.spyOn(Math, "random").mockReturnValue(0.25);
    const captureRequest = vi.fn();
    const failure = new Error("offline");
    const originalFetch = vi.fn(async () => {
      throw failure;
    });
    const instrumented = createInstrumentedFetch(originalFetch as typeof fetch, { captureRequest }, {});

    await expect(instrumented("/checkout", { method: "post" })).rejects.toBe(failure);

    const headers = new Headers(originalFetch.mock.calls[0]?.[1]?.headers);
    expect(headers.get("X-DebugBundle-Trace-Id")).toMatch(/^[0-9a-f-]{36}$/);
    expect(captureRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "POST",
        url: "/checkout",
        traceId: headers.get("X-DebugBundle-Trace-Id")
      }),
      expect.objectContaining({ statusCode: 0 }),
      { trace_id: headers.get("X-DebugBundle-Trace-Id") }
    );
  });

  it("supports URL and Request inputs, input headers, and successful explicit filters", async () => {
    const captureRequest = vi.fn();
    const originalFetch = vi.fn(async () => new Response(null, { status: 204 }));
    const instrumented = createInstrumentedFetch(originalFetch as typeof fetch, { captureRequest }, {
      tracePropagationTargets: ["https://api.example.com"],
      networkFilter: { statusCodes: [204] },
      headerAllowlist: ["x-debugbundle-trace-id", "x-request-id"]
    });

    await instrumented(new URL("https://api.example.com/health"), {
      headers: { "x-request-id": "req-1" }
    });
    const request = new Request("https://api.example.com/orders", {
      method: "patch",
      headers: { "X-DebugBundle-Trace-Id": "from-request" }
    });
    await instrumented(request);

    expect(captureRequest).toHaveBeenCalledTimes(2);
    expect(captureRequest.mock.calls[0]?.[0]).toMatchObject({
      method: "GET",
      url: "https://api.example.com/health",
      headers: {
        "x-request-id": "req-1",
        "x-debugbundle-trace-id": expect.any(String)
      }
    });
    expect(captureRequest.mock.calls[1]?.[0]).toMatchObject({
      method: "PATCH",
      traceId: "from-request"
    });
  });

  it("applies capture disablement, allow, deny, status, and duration filters", async () => {
    const captureRequest = vi.fn();
    const originalFetch = vi.fn(async () => new Response("", { status: 201 }));

    const cases = [
      { captureNetwork: false },
      { networkFilter: { urlDenylist: ["orders"] } },
      { networkFilter: { urlAllowlist: ["checkout"] } },
      { networkFilter: { statusCodes: [500] } },
      { networkFilter: { minResponseTime: Number.MAX_SAFE_INTEGER } }
    ];
    for (const options of cases) {
      await createInstrumentedFetch(originalFetch as typeof fetch, { captureRequest }, options)(
        "https://api.example.com/orders"
      );
    }
    expect(captureRequest).not.toHaveBeenCalled();

    await createInstrumentedFetch(originalFetch as typeof fetch, { captureRequest }, {
      networkFilter: { urlAllowlist: ["orders"], minResponseTime: 0 }
    })("https://api.example.com/orders");
    expect(captureRequest).toHaveBeenCalledOnce();
  });

  it("installs and restores global fetch instrumentation idempotently", async () => {
    const captureRequest = vi.fn();
    const originalFetch = vi.fn(async () => new Response("", { status: 500 }));
    vi.stubGlobal("fetch", originalFetch);
    vi.stubGlobal("XMLHttpRequest", undefined);

    const restore = instrumentDebugBundleNetwork({
      client: { captureRequest } as unknown as DebugBundleClient
    });
    const instrumentedFetch = globalThis.fetch;
    const secondRestore = instrumentDebugBundleNetwork({
      client: { captureRequest } as unknown as DebugBundleClient
    });
    await globalThis.fetch("/global");
    secondRestore();
    restore();

    expect(instrumentedFetch).not.toBe(originalFetch);
    expect(globalThis.fetch).not.toBe(instrumentedFetch);
    await globalThis.fetch("/restored");
    expect(originalFetch).toHaveBeenCalledTimes(2);
    expect(captureRequest).toHaveBeenCalledOnce();
  });

  it("instruments XMLHttpRequest load completion and restores its prototype", () => {
    class FakeXMLHttpRequest {
      status = 503;
      headers: Record<string, string> = {};
      private listeners = new Map<string, () => void>();

      open(_method: string, _url: string | URL): void {
        return undefined;
      }

      send(): void {
        this.listeners.get("loadend")?.();
      }

      setRequestHeader(name: string, value: string): void {
        this.headers[name] = value;
      }

      addEventListener(type: string, listener: () => void): void {
        this.listeners.set(type, listener);
      }
    }
    const originalOpen = FakeXMLHttpRequest.prototype.open;
    const originalSend = FakeXMLHttpRequest.prototype.send;
    const captureRequest = vi.fn();
    vi.stubGlobal("fetch", undefined);
    vi.stubGlobal("XMLHttpRequest", FakeXMLHttpRequest);

    const restore = instrumentDebugBundleNetwork({
      client: { captureRequest } as unknown as DebugBundleClient
    });
    const request = new FakeXMLHttpRequest();
    request.open("POST", "/orders");
    request.send();

    expect(request.headers["X-DebugBundle-Trace-Id"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(captureRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "POST",
        url: "/orders",
        traceId: request.headers["X-DebugBundle-Trace-Id"]
      }),
      expect.objectContaining({ statusCode: 503 }),
      { trace_id: request.headers["X-DebugBundle-Trace-Id"] }
    );
    restore();
    expect(FakeXMLHttpRequest.prototype.open).toBe(originalOpen);
    expect(FakeXMLHttpRequest.prototype.send).toBe(originalSend);
  });

  it("supports XHR requests without trace injection", () => {
    class FakeXMLHttpRequest {
      status = 200;
      listener: (() => void) | undefined;
      setRequestHeader = vi.fn();
      open(): void {
        return undefined;
      }
      send(): void {
        this.listener?.();
      }
      addEventListener(_type: string, listener: () => void): void {
        this.listener = listener;
      }
    }
    const captureRequest = vi.fn();
    vi.stubGlobal("fetch", undefined);
    vi.stubGlobal("XMLHttpRequest", FakeXMLHttpRequest);

    const restore = instrumentDebugBundleNetwork({
      client: { captureRequest } as unknown as DebugBundleClient,
      tracePropagationTargets: ["https://api.example.com"]
    });
    const request = new FakeXMLHttpRequest();
    request.open();
    request.send();

    expect(request.setRequestHeader).not.toHaveBeenCalled();
    expect(captureRequest).not.toHaveBeenCalled();
    restore();
  });

  it("preserves Request.headers including Authorization when injecting trace headers without init", async () => {
    const captureRequest = vi.fn();
    let seenHeaders: Headers | null = null;
    const originalFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      seenHeaders = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
      return new Response("", { status: 503 });
    });
    const instrumented = createInstrumentedFetch(originalFetch as typeof fetch, { captureRequest }, {
      tracePropagationTargets: ["https://api.example.com"],
      headerAllowlist: ["x-debugbundle-trace-id", "x-request-id"]
    });

    const request = new Request("https://api.example.com/orders", {
      method: "POST",
      headers: {
        Authorization: "Bearer super-secret-token",
        "X-Request-Id": "req-preserve-1",
        "X-Custom": "keep-me"
      }
    });
    await instrumented(request);

    expect(seenHeaders).not.toBeNull();
    expect(seenHeaders!.get("Authorization")).toBe("Bearer super-secret-token");
    expect(seenHeaders!.get("X-Request-Id")).toBe("req-preserve-1");
    expect(seenHeaders!.get("X-Custom")).toBe("keep-me");
    expect(seenHeaders!.get("X-DebugBundle-Trace-Id")).toMatch(/^[0-9a-f-]{36}$/);
    expect(captureRequest).toHaveBeenCalledTimes(1);
    expect(captureRequest.mock.calls[0]?.[0]?.headers).toEqual({
      "x-request-id": "req-preserve-1",
      "x-debugbundle-trace-id": seenHeaders!.get("X-DebugBundle-Trace-Id")
    });
  });

  it("does not reconstruct init when no trace header is injected or trace header already exists on Request", async () => {
    const captureRequest = vi.fn();
    const receivedInits: Array<RequestInit | undefined> = [];
    const originalFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      receivedInits.push(init);
      return new Response("", { status: 500 });
    });
    const instrumented = createInstrumentedFetch(originalFetch as typeof fetch, { captureRequest }, {
      tracePropagationTargets: ["https://api.example.com"]
    });

    const thirdPartyReq = new Request("https://third-party.example/data", {
      headers: { Authorization: "Bearer third-party" }
    });
    await instrumented(thirdPartyReq);

    const preTracedReq = new Request("https://api.example.com/orders", {
      headers: {
        Authorization: "Bearer pre-traced",
        "X-DebugBundle-Trace-Id": "existing-trace-id"
      }
    });
    await instrumented(preTracedReq);

    expect(receivedInits).toEqual([undefined, undefined]);
    expect(preTracedReq.headers.get("Authorization")).toBe("Bearer pre-traced");
    expect(captureRequest).toHaveBeenCalledTimes(2);
    expect(captureRequest.mock.calls[1]?.[0]).toMatchObject({
      traceId: "existing-trace-id",
      headers: { "x-debugbundle-trace-id": "existing-trace-id" }
    });
  });

  it("suppresses duplicate XHR capture and trace injection when React Native fetch delegates to XMLHttpRequest", async () => {
    class DelegatedXHR {
      status = 503;
      headerCalls: Array<[string, string]> = [];
      private listeners = new Map<string, Set<() => void>>();

      open(_method: string, _url: string | URL): void {
        return undefined;
      }

      setRequestHeader(name: string, value: string): void {
        this.headerCalls.push([name, value]);
      }

      send(): void {
        for (const listener of [...(this.listeners.get("loadend") ?? [])]) {
          listener();
        }
      }

      addEventListener(type: string, listener: () => void): void {
        const set = this.listeners.get(type) ?? new Set();
        set.add(listener);
        this.listeners.set(type, set);
      }

      removeEventListener(type: string, listener: () => void): void {
        this.listeners.get(type)?.delete(listener);
      }
    }

    const xhrs: DelegatedXHR[] = [];
    const syncDelegatingFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const xhr = new DelegatedXHR();
      xhrs.push(xhr);
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      xhr.open(init?.method ?? "GET", url);
      if (init?.headers) {
        new Headers(init.headers).forEach((value, key) => xhr.setRequestHeader(key, value));
      }
      xhr.send();
      return new Response("", { status: xhr.status });
    });

    const captureRequest = vi.fn();
    vi.stubGlobal("fetch", syncDelegatingFetch);
    vi.stubGlobal("XMLHttpRequest", DelegatedXHR);

    const restore = instrumentDebugBundleNetwork({
      client: { captureRequest } as unknown as DebugBundleClient,
      tracePropagationTargets: ["https://api.example.com"]
    });

    try {
      await globalThis.fetch("https://api.example.com/orders");
      await globalThis.fetch("https://third-party.example/fail");

      expect(captureRequest).toHaveBeenCalledTimes(2);
      const firstPartyTraceCalls = xhrs[0]!.headerCalls.filter(
        ([name]) => name.toLowerCase() === "x-debugbundle-trace-id"
      );
      expect(firstPartyTraceCalls).toHaveLength(1);
      expect(xhrs[1]!.headerCalls).toHaveLength(0);

      // Direct XHR still captures once and preserves a caller-supplied trace header.
      const direct = new DelegatedXHR();
      direct.open("POST", "https://api.example.com/direct");
      direct.setRequestHeader("X-DebugBundle-Trace-Id", "caller-xhr-trace");
      direct.send();

      expect(captureRequest).toHaveBeenCalledTimes(3);
      expect(
        direct.headerCalls.filter(([name]) => name.toLowerCase() === "x-debugbundle-trace-id")
      ).toEqual([["X-DebugBundle-Trace-Id", "caller-xhr-trace"]]);
    } finally {
      restore();
    }
  });

  it("suppresses async microtask XHR delegation and cleans up loadend listeners safely", async () => {
    const addedOptions: unknown[] = [];
    const removedCount = { count: 0 };

    class AsyncXHR {
      status = 502;
      headers: Record<string, string> = {};
      private listeners = new Set<() => void>();

      open(_method: string, _url: string | URL): void {
        return undefined;
      }

      setRequestHeader(name: string, value: string): void {
        if (name === "X-Throw") {
          throw new Error("InvalidStateError");
        }
        this.headers[name] = value;
      }

      send(): void {
        for (const listener of [...this.listeners]) {
          listener();
        }
      }

      addEventListener(_type: string, listener: () => void, options?: unknown): void {
        addedOptions.push(options);
        this.listeners.add(listener);
      }

      removeEventListener(_type: string, listener: () => void): void {
        if (this.listeners.delete(listener)) {
          removedCount.count += 1;
        }
      }
    }

    const originalSetHeader = AsyncXHR.prototype.setRequestHeader;
    const asyncFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      await Promise.resolve();
      const xhr = new AsyncXHR();
      xhr.open("GET", typeof input === "string" ? input : String(input));
      if (init?.headers) {
        new Headers(init.headers).forEach((value, key) => xhr.setRequestHeader(key, value));
      }
      xhr.send();
      return new Response("", { status: 502 });
    });

    const captureRequest = vi.fn();
    vi.stubGlobal("fetch", asyncFetch);
    vi.stubGlobal("XMLHttpRequest", AsyncXHR);

    const restore = instrumentDebugBundleNetwork({
      client: { captureRequest } as unknown as DebugBundleClient
    });

    try {
      await globalThis.fetch("/async-delegated");
      expect(captureRequest).toHaveBeenCalledTimes(1);

      const direct = new AsyncXHR();
      direct.open("GET", "/direct-cleanup");
      direct.send();
      // Firing send again with the same listeners should not leak duplicates from earlier loadend.
      expect(addedOptions).toContainEqual({ once: true });
      expect(removedCount.count).toBe(1);
      expect(captureRequest).toHaveBeenCalledTimes(2);
    } finally {
      restore();
    }
    expect(AsyncXHR.prototype.setRequestHeader).toBe(originalSetHeader);
  });

  it("swallows SDK errors inside XHR wrappers and handles synchronous fetch throws safely", async () => {
    class HostileXHR {
      status = 500;
      private listener: (() => void) | undefined;

      open(_method: string, _url: string | URL): void {
        return undefined;
      }

      setRequestHeader(): void {
        throw new Error("InvalidStateError");
      }

      send(): void {
        this.listener?.();
      }

      addEventListener(_type: string, listener: () => void): void {
        this.listener = listener;
      }

      removeEventListener(): void {
        throw new Error("cleanup error");
      }
    }

    const captureRequest = vi.fn(() => {
      throw new Error("capture failed");
    });
    vi.stubGlobal("fetch", undefined);
    vi.stubGlobal("XMLHttpRequest", HostileXHR);

    const restore = instrumentDebugBundleNetwork({
      client: { captureRequest } as unknown as DebugBundleClient
    });
    try {
      const xhr = new HostileXHR();
      expect(() => xhr.open("GET", "/safe")).not.toThrow();
      expect(() => xhr.send()).not.toThrow();
      expect(captureRequest).toHaveBeenCalledTimes(1);
    } finally {
      restore();
    }

    const syncError = new Error("sync boom");
    const syncCapture = vi.fn();
    const throwingFetch = createInstrumentedFetch(
      (() => {
        throw syncError;
      }) as unknown as typeof fetch,
      { captureRequest: syncCapture },
      {}
    );
    await expect(throwingFetch("/sync-throw")).rejects.toBe(syncError);
    expect(syncCapture).toHaveBeenCalledTimes(1);
  });
});

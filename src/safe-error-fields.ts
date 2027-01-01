/** Read primitive native error fields without calling application accessors. */
const NativeError = Error;
const domExceptionPrototype = typeof DOMException === "function" ? DOMException.prototype : undefined;
const domNameGetter = domExceptionPrototype ? Object.getOwnPropertyDescriptor(domExceptionPrototype, "name")?.get : undefined;
const domMessageGetter = domExceptionPrototype ? Object.getOwnPropertyDescriptor(domExceptionPrototype, "message")?.get : undefined;
const nativeProtoStackGetter = Object.getOwnPropertyDescriptor(NativeError.prototype, "stack")?.get;
const nativePrototypes = new Set([NativeError.prototype, TypeError.prototype, RangeError.prototype, ReferenceError.prototype,
  SyntaxError.prototype, URIError.prototype, EvalError.prototype,
  ...(typeof AggregateError === "function" ? [AggregateError.prototype] : []),
  ...(domExceptionPrototype ? [domExceptionPrototype] : [])]);
const brandDescriptor = Object.getOwnPropertyDescriptor(NativeError, "isError");
export const nativeBrand = brandDescriptor && "value" in brandDescriptor && typeof brandDescriptor.value === "function"
  ? brandDescriptor.value as (value: unknown) => boolean : undefined;
// Node 24+ ships a built-in Error.prepareStackTrace that formats stacks natively without calling user accessors.
const builtinPrepareStackTrace = (() => {
  const descriptor = Object.getOwnPropertyDescriptor(NativeError, "prepareStackTrace");
  if (!descriptor || !("value" in descriptor) || typeof descriptor.value !== "function") return undefined;
  if (descriptor.value.name !== "ErrorPrepareStackTrace") return undefined;
  try {
    return Function.prototype.toString.call(descriptor.value).includes("internalPrepareStackTrace")
      ? descriptor.value : undefined;
  } catch {
    return undefined;
  }
})();
let nativeStackGetter: (() => unknown) | undefined;

function isSafeDomGetter(prototype: object, key: string, getter: (() => unknown) | undefined): boolean {
  if (!domExceptionPrototype || prototype !== domExceptionPrototype || !getter) return false;
  return (key === "name" && getter === domNameGetter) || (key === "message" && getter === domMessageGetter);
}

export function errorField(value: object, key: string): unknown {
  const own = Object.getOwnPropertyDescriptor(value, key);
  if (own) return "value" in own ? own.value : undefined;
  let prototype = Object.getPrototypeOf(value);
  for (let depth = 0; prototype && depth < 4; depth++) {
    if (!nativePrototypes.has(prototype)) return undefined;
    const descriptor = Object.getOwnPropertyDescriptor(prototype, key);
    if (descriptor) {
      if ("value" in descriptor) return descriptor.value;
      if (isSafeDomGetter(prototype, key, descriptor.get)) {
        try { return descriptor.get!.call(value); } catch { return undefined; }
      }
      return undefined;
    }
    prototype = Object.getPrototypeOf(prototype);
  }
  return undefined;
}
export function safeErrorStack(value: object): unknown {
  let hasNativeErrorPrototype = false;
  let prototype = Object.getPrototypeOf(value);
  for (let depth = 0; prototype && depth < 4; depth++) {
    if (!nativePrototypes.has(prototype) && prototype !== Object.prototype) return undefined;
    if (nativePrototypes.has(prototype)) hasNativeErrorPrototype = true;
    for (const key of ["name", "message"]) {
      const descriptor = Object.getOwnPropertyDescriptor(prototype, key);
      if (descriptor && !isSafeDomGetter(prototype, key, descriptor.get) &&
        (!("value" in descriptor) || typeof descriptor.value !== "string" || descriptor.value.length > 8192)) return undefined;
    }
    prototype = Object.getPrototypeOf(prototype);
  }
  for (const key of ["name", "message"]) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && (!("value" in descriptor) || typeof descriptor.value !== "string" || descriptor.value.length > 8192)) return undefined;
  }
  const limit = Object.getOwnPropertyDescriptor(NativeError, "stackTraceLimit");
  if (limit && (!("value" in limit) || typeof limit.value !== "number" || limit.value < 0 || limit.value > 64)) return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(value, "stack");
  if (descriptor && "value" in descriptor) return descriptor.value;
  const formatter = Object.getOwnPropertyDescriptor(NativeError, "prepareStackTrace");
  if (formatter && (!("value" in formatter) || (formatter.value !== undefined && formatter.value !== builtinPrepareStackTrace))) return undefined;
  if (descriptor?.get && nativeBrand?.(value)) {
    nativeStackGetter ??= Object.getOwnPropertyDescriptor(new NativeError(), "stack")?.get;
    if (descriptor.get === nativeStackGetter) {
      try { return descriptor.get.call(value); } catch { return undefined; }
    }
  }
  if (!descriptor && hasNativeErrorPrototype && (!nativeBrand || nativeBrand(value))) {
    const protoStackGetter = Object.getOwnPropertyDescriptor(NativeError.prototype, "stack")?.get;
    if (nativeProtoStackGetter !== undefined && protoStackGetter === nativeProtoStackGetter) {
      try { return protoStackGetter.call(value); } catch { return undefined; }
    }
  }
  return undefined;
}

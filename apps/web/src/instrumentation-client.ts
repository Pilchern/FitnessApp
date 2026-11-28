/**
 * Runs before the app hydrates (Next 15.3+). Keep it tiny.
 *
 * React's server-action encoder checks every argument with
 * `value instanceof BigInt64Array` / `BigUint64Array`. Safari before 15 (the
 * iOS 12 iPad) has neither, so the bare identifier throws a ReferenceError
 * and no server action can be called. A constructor nothing is an instance of
 * makes those checks return false, which is the true answer there.
 */
type LegacyGlobals = Record<string, unknown>;

const g = globalThis as unknown as LegacyGlobals;
for (const name of ["BigInt64Array", "BigUint64Array"]) {
  if (typeof g[name] === "undefined") {
    g[name] = function Unsupported() {
      throw new TypeError(`${name} is not supported in this browser`);
    };
  }
}

export {};

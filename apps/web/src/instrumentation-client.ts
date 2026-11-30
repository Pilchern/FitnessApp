/**
 * Runs before the app hydrates (Next 15.3+). Keep it tiny. Everything here
 * exists for the iOS 12 iPad (Safari 12.1).
 */
type LegacyGlobals = Record<string, unknown>;

const g = globalThis as unknown as LegacyGlobals;

/*
 * React's server-action encoder checks every argument with
 * `value instanceof BigInt64Array` / `BigUint64Array`. Safari before 15 has
 * neither, so the bare identifier throws a ReferenceError and no server
 * action can be called. A constructor nothing is an instance of makes those
 * checks return false, which is the true answer there.
 */
for (const name of ["BigInt64Array", "BigUint64Array"]) {
  if (typeof g[name] === "undefined") {
    g[name] = function Unsupported() {
      throw new TypeError(`${name} is not supported in this browser`);
    };
  }
}

/*
 * SubmitEvent.submitter is Safari 15.4+. React reads it to add the tapped
 * button's name/value to a <form action> submission, so without it forms with
 * several named submit buttons (skip reason, red-flag stop, gate clear/reset)
 * post without that field. Remember the last submit button clicked and hand
 * it to the submit event before React's root listener sees it.
 */
if (
  typeof document !== "undefined" &&
  !(typeof SubmitEvent !== "undefined" && "submitter" in SubmitEvent.prototype)
) {
  let lastSubmitter: HTMLButtonElement | HTMLInputElement | null = null;
  document.addEventListener(
    "click",
    (event) => {
      const target = event.target as Element | null;
      const control =
        target && typeof target.closest === "function"
          ? (target.closest("button, input") as
              | HTMLButtonElement
              | HTMLInputElement
              | null)
          : null;
      lastSubmitter =
        control && control.form && control.type === "submit" ? control : null;
    },
    true,
  );
  document.addEventListener(
    "submit",
    (event) => {
      const submitter =
        lastSubmitter && lastSubmitter.form === event.target
          ? lastSubmitter
          : null;
      lastSubmitter = null;
      if (!("submitter" in event)) {
        Object.defineProperty(event, "submitter", {
          configurable: true,
          value: submitter,
        });
      }
    },
    true,
  );
}

/*
 * Array.prototype.at / String.prototype.at are Safari 15.4+. Next's own
 * client code reads redirect digests with `.at(-2)` (a server action that
 * redirects, e.g. saving a ride), which throws a TypeError on Safari 12.
 */
for (const proto of [Array.prototype, String.prototype] as unknown as {
  at?: unknown;
  length: number;
}[]) {
  if (typeof proto.at !== "function") {
    Object.defineProperty(proto, "at", {
      configurable: true,
      writable: true,
      value: function at(this: { length: number }, index: number) {
        const n = Math.trunc(index) || 0;
        const i = n < 0 ? this.length + n : n;
        return i < 0 || i >= this.length
          ? undefined
          : (this as unknown as Record<number, unknown>)[i];
      },
    });
  }
}

export {};

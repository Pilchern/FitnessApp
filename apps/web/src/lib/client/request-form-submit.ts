/**
 * `form.requestSubmit()` without the Safari 16 floor. Older Safari (the iPad
 * mini on iOS 12) has no requestSubmit, and calling it threw inside effects,
 * which took the page down to the error boundary. React's <form action>
 * listens for the submit event at the root, so a dispatched one runs the
 * action the same way.
 */
export function requestFormSubmit(form: HTMLFormElement | null | undefined) {
  if (!form) return;
  if (typeof form.requestSubmit === "function") {
    form.requestSubmit();
    return;
  }
  form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
}

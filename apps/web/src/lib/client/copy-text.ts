/**
 * Copies text to the clipboard. `navigator.clipboard` is Safari 13.1+; the
 * iOS 12 iPad falls back to a selected textarea and execCommand("copy"),
 * which iOS allows inside a tap handler.
 */
export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const area = document.createElement("textarea");
  area.value = text;
  // 16px stops iOS zooming; off-screen so nothing flashes.
  area.style.cssText = "position:fixed;top:0;left:-9999px;font-size:16px;";
  document.body.appendChild(area);
  area.focus();
  area.setSelectionRange(0, text.length);
  const copied = document.execCommand("copy");
  document.body.removeChild(area);
  if (!copied) throw new Error("Copy is not available in this browser.");
}

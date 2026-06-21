/**
 * Trigger a download from an async URL source. Works for both regular URLs
 * (web preview) and `data:` URLs (offline-first build) — including inside
 * the Capacitor Android WebView.
 */
export async function triggerDownload(urlPromise, suggestedName) {
  const url = await urlPromise;
  if (!url) return;
  const a = document.createElement("a");
  a.href = url;
  if (suggestedName) a.download = suggestedName;
  // Required for data: URLs in some browsers to trigger save dialog
  a.rel = "noopener";
  a.target = "_self";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => a.remove(), 100);
}

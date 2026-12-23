/** Finds out whether GitHub has a newer version than this one. */
const PROJECT = "https://github.com/blaiselnelson/variax-editor";
const LATEST = "https://api.github.com/repos/blaiselnelson/variax-editor/releases/latest";
const DOWNLOADS = `${PROJECT}/releases/download/`;

/** "v1.2.3" or "1.2.3" as numbers, or null for anything else. */
function parseVersion(text) {
  const parts = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(text ?? "");
  return parts && parts.slice(1).map(Number);
}

export function isNewer(candidate, current) {
  const [a, b] = [parseVersion(candidate), parseVersion(current)];
  if (!a || !b) return false;
  const i = a.findIndex((part, at) => part !== b[at]);
  return i !== -1 && a[i] > b[i];
}

/** The only addresses the page may open in the browser. */
export function isDownload(url) {
  return url.startsWith(DOWNLOADS) && URL.canParse(url) && new URL(url).href === url;
}

/** The newer version and its .dmg, or null when this is the latest. Throws when GitHub can't be asked. */
export async function findUpdate(current, fetch) {
  const response = await fetch(LATEST, {
    headers: { accept: "application/vnd.github+json" },
    credentials: "omit",
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status === 404) return null; // nothing released, or the repository is private
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const release = await response.json();
  if (!isNewer(release.tag_name, current)) return null;
  const url = release.assets?.map((asset) => String(asset.browser_download_url)).find((u) => u.endsWith(".dmg") && isDownload(u));
  return url ? { version: release.tag_name.replace(/^v/, ""), url } : null;
}

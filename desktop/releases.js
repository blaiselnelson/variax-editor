/** Finds the latest release of this project on GitHub. */
const PROJECT = "https://github.com/blaiselnelson/variax-editor";
const LATEST = "https://api.github.com/repos/blaiselnelson/variax-editor/releases/latest";
const PAGES = `${PROJECT}/releases/`;
const DOWNLOADS = `${PAGES}download/`;

const isPlain = (url) => URL.canParse(url) && new URL(url).href === url;
const isDownload = (url) => url.startsWith(DOWNLOADS) && isPlain(url);
/** The only addresses the page may open in the browser. */
export const isReleaseLink = (url) => url.startsWith(PAGES) && isPlain(url);
export const releasePage = (version) => `${PAGES}tag/v${version}`;

/** null when nothing is released. Throws when GitHub can't be asked. */
export async function latestRelease(fetch) {
  const response = await fetch(LATEST, {
    headers: { accept: "application/vnd.github+json" },
    credentials: "omit",
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const { tag_name: tag, assets = [] } = await response.json();
  const find = (ending) => assets.map((asset) => String(asset.browser_download_url)).find((url) => url.endsWith(ending) && isDownload(url));
  return { version: String(tag).replace(/^v/, ""), dmg: find(".dmg"), update: find(".update") };
}

export async function download(url, fetch) {
  const response = await fetch(url, { credentials: "omit", signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

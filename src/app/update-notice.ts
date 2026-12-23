/** What the Mac app says about versions. Only desktop/main.js sends this event: a browser never does. */
interface Notice {
  kind: "ready" | "updated" | "download";
  version: string;
  url?: string;
}

const TEXTS: Record<Notice["kind"], (version: string) => string> = {
  ready: (version) => `Version ${version} is downloaded. It starts the next time you open the app.`,
  updated: (version) => `Variax Editor was updated to version ${version}.`,
  download: (version) =>
    `Version ${version} can't install itself. Download it, quit this app, and drag the new one to Applications. macOS may ask you to approve it again.`,
};

export function setUpUpdateNotice(notice: HTMLElement): void {
  const link = notice.querySelector<HTMLAnchorElement>("#update-link")!;
  addEventListener("app-update", (event) => {
    const { kind, version, url } = (event as CustomEvent<Notice>).detail;
    notice.querySelector("#update-text")!.textContent = TEXTS[kind](version);
    link.hidden = !url;
    link.href = url ?? "";
    link.textContent = kind === "download" ? "Download" : "What's new";
    notice.hidden = false;
  });
  notice.querySelector("#update-close")!.addEventListener("click", () => (notice.hidden = true));
}

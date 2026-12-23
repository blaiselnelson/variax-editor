/** Shows that a newer Mac app exists. Only the app sends this event, from desktop/main.js: a browser never does. */
export function setUpUpdateNotice(notice: HTMLElement): void {
  const link = notice.querySelector<HTMLAnchorElement>("#update-download")!;
  addEventListener("app-update", (event) => {
    const { version, url } = (event as CustomEvent<{ version: string; url: string }>).detail;
    notice.querySelector("#update-text")!.textContent =
      `Variax Editor ${version} is available. Download it, quit this app, and drag the new one to Applications. macOS may ask you to approve it again.`;
    link.href = url;
    notice.hidden = false;
  });
  notice.querySelector("#update-later")!.addEventListener("click", () => (notice.hidden = true));
}

/**
 * Variax Editor as a Mac app: one window that shows the same page as
 * dist/index.html. Electron carries the USB support of Chrome, which the web
 * view built into macOS lacks.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { app, BrowserWindow, dialog, Menu, net, session, shell } from "electron";
import { download, isReleaseLink, latestRelease, releasePage } from "./releases.js";

// Next to this file in the app and in an update, but not while developing.
const BUILT = join(import.meta.dirname, "page", "index.html");
const PAGE = existsSync(BUILT) ? BUILT : join(import.meta.dirname, "..", "dist", "index.html");
const PROJECT = "https://github.com/blaiselnelson/variax-editor";
/** The Line 6 Variax USB Interface, as in src/device/webusb.ts. */
const isVariaxInterface = (device) => device.vendorId === 0x0e41 && device.productId === 0x534d;

/** Options the page takes from its address. An app has no address bar, so the Guitar menu sets them. */
const options = { "untested-storing": false, demo: false };
/** @type {BrowserWindow | null} */
let window = null;
/** How many times a page was asked for. */
let loads = 0;
/** Done when no page is loading. */
let loading = Promise.resolve();
/** What boot.js offers: which version this is, and how to install another. */
let program;
/** What the page should say about versions: `{ kind, version, url }`. */
let notice = null;

/** The options that the page on show was really loaded with. */
function readOptions() {
  const shown = new URL(window?.webContents.getURL() || "about:blank").searchParams;
  for (const name of Object.keys(options)) options[name] = shown.has(name);
  Menu.setApplicationMenu(buildMenu());
}

/**
 * One page at a time: Electron sometimes ignores a page that is asked for while
 * another is starting. When several are waiting, only the last one matters.
 */
function loadPage(wanted) {
  Object.assign(options, wanted); // the menu may be used again before the page is there
  const load = ++loads;
  loading = loading.then(async () => {
    if (load !== loads || !window) return;
    const search = Object.keys(options).filter((name) => options[name]).join("&");
    // Fails when the user chooses to keep their unsaved changes. The page then stays as it was.
    await window.loadFile(PAGE, { search }).catch(() => {});
    if (load === loads) readOptions();
  });
  return loading;
}

/** The page shows the notice, so that it never covers anything or interrupts work. */
function showNotice() {
  if (!notice || !window) return;
  const script = `dispatchEvent(new CustomEvent("app-update", { detail: ${JSON.stringify(notice)} }))`;
  window.webContents.executeJavaScript(script).catch(() => {});
}

/**
 * Fetches a newer version for the next start. It never restarts the app: that
 * could cost unsaved work, or cut off the guitar. Returns what to tell a user
 * who asked, or null when the page shows it.
 */
async function lookForUpdate() {
  const fetch = (...request) => net.fetch(...request);
  let latest;
  try {
    latest = await latestRelease(fetch);
  } catch (error) {
    console.error(error);
    return "Couldn't check for a new version. Check your internet connection and try again.";
  }
  if (!latest || !program.isNewer(latest.version, program.version)) return `No version newer than ${program.version} was found.`;
  let ready = null;
  if (program.updatesItself && latest.update) {
    try {
      ready = program.install(await download(latest.update, fetch));
    } catch (error) {
      console.error(error);
      return `Version ${latest.version} is out, but it wasn't installed. ${error.message}`;
    }
  }
  notice = ready
    ? { kind: "ready", version: ready }
    : { kind: "download", version: latest.version, url: latest.dmg ?? releasePage(latest.version) };
  showNotice();
  return null;
}

/** When the app opens, `asked` is false and problems are kept quiet. */
async function checkForUpdate(asked) {
  const message = await lookForUpdate();
  if (message && asked && window) await dialog.showMessageBox(window, { message, buttons: ["OK"] });
}

/** Tells boot.js that this version works, and the user when it is a new one. */
async function pageLoaded() {
  const works = await window?.webContents.executeJavaScript('document.querySelector("#theme").textContent !== ""').catch(() => false);
  if (!works) return;
  program.started();
  const seen = join(app.getPath("userData"), "last-version.txt");
  const last = existsSync(seen) ? readFileSync(seen, "utf8") : program.version;
  if (program.isNewer(program.version, last)) notice ??= { kind: "updated", version: program.version, url: releasePage(program.version) };
  writeFileSync(seen, program.version);
  showNotice();
}

async function setOption(name, on) {
  if (!window) return;
  if (name === "untested-storing" && on) {
    const { response } = await dialog.showMessageBox(window, {
      type: "warning",
      message: "Allow storing presets on the guitar?",
      detail:
        "This has never been tried on a real guitar, and it replaces presets. " +
        "First make a backup, and keep a copy of it somewhere safe.\n\n" +
        "The page reloads, so connect again afterwards. This switches itself off when you quit.",
      buttons: ["Cancel", "Allow storing"],
      defaultId: 0,
      cancelId: 0,
    });
    if (response !== 1) return Menu.setApplicationMenu(buildMenu()); // unticks the menu item
  }
  await loadPage({ ...options, [name]: on });
}

function buildMenu() {
  const toggle = (label, name) => ({
    id: name,
    label,
    type: "checkbox",
    checked: options[name],
    click: (item) => void setOption(name, item.checked),
  });
  return Menu.buildFromTemplate([
    { role: "appMenu" },
    { label: "File", submenu: [{ role: "close" }] },
    { role: "editMenu" },
    {
      label: "Guitar",
      submenu: [toggle("Allow Storing on Guitar (Untested)…", "untested-storing"), toggle("Use a Simulated Guitar", "demo")],
    },
    {
      label: "View",
      submenu: [
        { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" },
        { type: "separator" }, { role: "togglefullscreen" }, { role: "toggleDevTools" },
      ],
    },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [
        { id: "check-for-update", label: "Check for Updates…", click: () => void checkForUpdate(true) },
        { label: "Variax Editor on GitHub", click: () => void shell.openExternal(PROJECT) },
      ],
    },
  ]);
}

/** Like a browser: straight to Downloads, never over an existing file. */
function downloadPath(filename) {
  const name = basename(filename);
  const extension = extname(name);
  const folder = app.getPath("downloads");
  let path = join(folder, name);
  for (let i = 1; existsSync(path); i++) path = join(folder, `${name.slice(0, name.length - extension.length)} (${i})${extension}`);
  return path;
}

function setUpSession() {
  const { defaultSession } = session;
  // The page needs the USB interface and nothing else.
  defaultSession.setPermissionCheckHandler((_contents, permission) => permission === "usb");
  defaultSession.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  defaultSession.on("select-usb-device", (event, { deviceList }, choose) => {
    event.preventDefault();
    choose(deviceList.find(isVariaxInterface)?.deviceId); // nothing found: the page says to check the cable
  });
  defaultSession.on("will-download", (_event, item) => {
    item.setSavePath(downloadPath(item.getFilename()));
    item.once("done", (_done, state) => {
      if (state === "completed") return;
      // The page can't tell, and a backup that wasn't saved must not go unnoticed.
      dialog.showErrorBox(
        `${item.getFilename()} was NOT saved`,
        "Check that there is space on the disk, and that Variax Editor may use your Downloads folder: " +
          "System Settings, Privacy & Security, Files & Folders. Then save again.",
      );
    });
  });
}

function openWindow() {
  window = new BrowserWindow({
    width: 1320,
    height: 1000,
    minWidth: 480,
    minHeight: 480,
    backgroundColor: "#191a1c",
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false, // its dictionaries would be fetched from Google
      backgroundThrottling: false, // a backup goes on while the window is hidden
    },
  });
  const { webContents } = window;
  // The links of the update notice go to the browser. Nothing else may open a window.
  webContents.setWindowOpenHandler(({ url }) => {
    if (isReleaseLink(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  webContents.on("did-finish-load", () => void pageLoaded()); // also after a reload
  // Also stops a file dropped on the window from replacing the page.
  webContents.on("will-navigate", (event) => {
    event.preventDefault();
    const { href, search, searchParams } = new URL(event.url);
    // The page's own link to the simulated guitar.
    if (href === `${pathToFileURL(PAGE).href}${search}`) void loadPage({ ...options, demo: searchParams.has("demo") });
  });
  // Chrome asks this by itself. Electron would refuse to close without a word.
  webContents.on("will-prevent-unload", (event) => {
    const response = dialog.showMessageBoxSync(window, {
      type: "warning",
      message: "Discard your unsaved changes?",
      detail: "To keep them, cancel and click Save a copy.",
      buttons: ["Cancel", "Discard changes"],
      defaultId: 0,
      cancelId: 0,
    });
    if (response === 1) event.preventDefault(); // which means: do leave
  });
  window.on("closed", () => (window = null));
  void loadPage(options);
}

export function run(offered) {
  program = offered;
  app.setAboutPanelOptions({ applicationVersion: program.version, version: `Electron ${process.versions.electron}` });
  app.on("second-instance", () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.on("window-all-closed", () => app.quit());
  void app.whenReady().then(() => {
    setUpSession();
    openWindow();
    void checkForUpdate(false);
  });
}

/**
 * Starts the newest version of the app: the one inside the .dmg, or an update
 * downloaded since. Updates are kept in the app's data folder and the installed
 * app never changes, so macOS doesn't ask to approve it again.
 *
 * Every start checks the signature. A version that fails to start is given up,
 * and the one before it runs instead.
 *
 * Updates can't replace this file, signed.js or update-key.pem.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { app } from "electron";
import { ENGINE, isNewer, openUpdate } from "./signed.js";

const KEY = app.isPackaged ? join(process.resourcesPath, "update-key.pem") : join(import.meta.dirname, "update-key.pem");
/** A start can also be cut short by the user, so one failure isn't proof. */
const MAX_FAILED_STARTS = 2;

const folder = join(app.getPath("userData"), "updates");
const newest = join(folder, "newest.update");
const previous = join(folder, "previous.update");
const startsFile = join(folder, "failed-starts.json");

const publicKey = existsSync(KEY) ? readFileSync(KEY, "utf8") : null;

function failedStarts() {
  try {
    return JSON.parse(readFileSync(startsFile, "utf8")) ?? {};
  } catch {
    return {};
  }
}
function setFailedStarts(version, count) {
  mkdirSync(folder, { recursive: true });
  writeFileSync(startsFile, JSON.stringify({ ...failedStarts(), [version]: count }));
}
const isUsable = (update) => update.engine === ENGINE && (failedStarts()[update.version] ?? 0) < MAX_FAILED_STARTS;

/** The updates that may run instead of the version in the .dmg, newest first. */
function downloaded() {
  if (!publicKey) return [];
  return [newest, previous].flatMap((path) => {
    try {
      const update = openUpdate(readFileSync(path), publicKey);
      return isNewer(update.version, app.getVersion()) && isUsable(update) ? [update] : [];
    } catch {
      return []; // absent, damaged or not ours
    }
  });
}

/** What main.js gets to know and do. */
function program(version) {
  return {
    version,
    isNewer,
    /** Whether updates install themselves. Without a key this copy can only point to a .dmg. */
    updatesItself: publicKey !== null,
    /** Call once the page works. */
    started: () => failedStarts()[version] && setFailedStarts(version, 0),
    /** Keeps an update for the next start. Returns its version, or null when it needs a new .dmg. */
    install(bytes) {
      const update = openUpdate(bytes, publicKey);
      if (!isNewer(update.version, version)) throw new Error("The update isn't newer.");
      if (!isUsable(update)) return null;
      mkdirSync(folder, { recursive: true });
      const incoming = `${newest}.part`;
      writeFileSync(incoming, bytes);
      // Keep the running version to fall back on, not one that was never started.
      if (existsSync(newest) && openUpdate(readFileSync(newest), publicKey).version === version) renameSync(newest, previous);
      renameSync(incoming, newest);
      return update.version;
    },
  };
}

async function start() {
  const unpacked = join(folder, "unpacked");
  rmSync(unpacked, { recursive: true, force: true });
  for (const { version, files } of downloaded()) {
    try {
      setFailedStarts(version, (failedStarts()[version] ?? 0) + 1); // until started() says otherwise
      const running = join(unpacked, version); // its own folder, as a failed import is remembered by path
      for (const [name, text] of Object.entries(files)) {
        mkdirSync(dirname(join(running, name)), { recursive: true });
        writeFileSync(join(running, name), text);
      }
      const { run } = await import(pathToFileURL(join(running, "main.js")).href);
      return run(program(version));
    } catch (error) {
      console.error(`Version ${version} didn't start`, error);
    }
  }
  const { run } = await import("./main.js");
  run(program(app.getVersion()));
}

// Two copies would compete for the USB interface, and for the files above.
if (app.requestSingleInstanceLock()) await start();
else app.quit();

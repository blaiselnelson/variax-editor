/**
 * Writes the signed update for the version in package.json. Needs the private
 * key in MAC_APP_UPDATE_KEY, and refuses one that doesn't belong to update-key.pem.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ENGINE, openUpdate, signUpdate } from "./signed.js";

const here = (...path) => join(import.meta.dirname, ...path);
const text = (...path) => readFileSync(here(...path), "utf8");
const { version } = JSON.parse(text("package.json"));

const update = {
  version,
  engine: ENGINE,
  files: {
    "package.json": JSON.stringify({ type: "module" }),
    "main.js": text("main.js"),
    "releases.js": text("releases.js"),
    "page/index.html": text("..", "dist", "index.html"),
  },
};
function stop(reason) {
  console.error(`::error::Nothing was released. ${reason}`);
  process.exit(1);
}
const key = process.env.MAC_APP_UPDATE_KEY;
if (!key) stop("The secret MAC_APP_UPDATE_KEY is missing from the environment mac-app-release.");
let file;
try {
  file = signUpdate(update, key);
} catch {
  stop("The secret MAC_APP_UPDATE_KEY isn't a complete private key.");
}
try {
  openUpdate(file, text("update-key.pem"));
} catch {
  stop("The secret MAC_APP_UPDATE_KEY doesn't belong to desktop/update-key.pem, so installed apps would refuse the update.");
}
mkdirSync(here("release"), { recursive: true });
writeFileSync(here("release", `Variax-Editor-${version}.update`), file);
console.log(`Signed version ${version}, ${file.length} bytes`);

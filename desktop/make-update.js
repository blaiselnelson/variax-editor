/**
 * Writes the signed update for the version in package.json. Needs the private
 * key in UPDATE_KEY, and refuses one that doesn't belong to update-key.pem.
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
if (!process.env.UPDATE_KEY) throw new Error("UPDATE_KEY is empty: the private key is missing.");
const file = signUpdate(update, process.env.UPDATE_KEY);
openUpdate(file, text("update-key.pem"));
mkdirSync(here("release"), { recursive: true });
writeFileSync(here("release", `Variax-Editor-${version}.update`), file);
console.log(`Signed version ${version}, ${file.length} bytes`);

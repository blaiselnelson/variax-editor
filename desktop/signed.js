/**
 * Signed updates. One file holds a signature on its first line and then, as
 * JSON, the parts of the app that change: `{ version, engine, files }`.
 */
import { createPublicKey, sign, verify } from "node:crypto";

/** What a program needs from boot.js and Electron. An update for another number needs a new .dmg. */
export const ENGINE = 1;
export const MAX_BYTES = 20_000_000;
const FILE_NAME = /^(\w[\w-]*\/)*\w[\w-]*\.(js|json|html)$/;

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

export function signUpdate(update, privateKey) {
  const content = Buffer.from(JSON.stringify(update));
  return Buffer.concat([Buffer.from(`${sign("sha256", content, privateKey).toString("base64")}\n`), content]);
}

/** Looks at nothing in the file before its signature has been checked. */
export function openUpdate(bytes, publicKey) {
  const file = Buffer.from(bytes);
  const end = file.indexOf("\n");
  const content = file.subarray(end + 1);
  const signature = Buffer.from(file.subarray(0, Math.max(end, 0)).toString("latin1"), "base64");
  if (end < 1 || file.length > MAX_BYTES || !verify("sha256", content, createPublicKey(publicKey), signature)) {
    throw new Error("The update isn't signed by this project.");
  }
  const update = JSON.parse(content.toString());
  const names = Object.keys(update.files ?? {});
  if (!parseVersion(update.version) || !names.includes("main.js") || !names.every((name) => FILE_NAME.test(name))) {
    throw new Error("The update is incomplete.");
  }
  return update;
}

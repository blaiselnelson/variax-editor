/**
 * Takes an app through real updates: from the version in the .dmg to a newer
 * one, then a forged, a broken and an incompatible one. Pass a copy of the
 * built app, or nothing to test this folder. Only GitHub is replaced. The copy
 * gets a key made for this test, as the real private key is not available here.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { ENGINE, signUpdate } from "./signed.js";

const [bundle] = process.argv.slice(2);
const work = mkdtempSync(join(tmpdir(), "variax-update-"));
const pair = () =>
  generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "sec1", format: "pem" },
  });
const ours = pair();
const theirs = pair();

let launch;
let installed;
if (bundle) {
  installed = join(bundle, "Contents");
  writeFileSync(join(installed, "Resources", "update-key.pem"), ours.publicKey);
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", bundle], { stdio: "inherit" });
  launch = { executablePath: join(installed, "MacOS", "Variax Editor"), args: [] };
} else {
  installed = join(work, "desktop");
  for (const name of ["boot.js", "signed.js", "main.js", "releases.js", "package.json"]) cpSync(join(import.meta.dirname, name), join(installed, name));
  cpSync(join(import.meta.dirname, "..", "dist"), join(work, "dist"), { recursive: true });
  writeFileSync(join(installed, "update-key.pem"), ours.publicKey);
  launch = { args: [installed] };
}
launch.args.push(`--user-data-dir=${join(work, "profile")}`, ...(process.platform === "linux" ? ["--no-sandbox"] : []));

/** A fingerprint of every installed file, to show that updates leave them alone. */
const fingerprint = () => {
  const hash = createHash("sha256");
  for (const entry of readdirSync(installed, { recursive: true, withFileTypes: true }).sort((a, b) => join(a.parentPath, a.name) < join(b.parentPath, b.name) ? -1 : 1)) {
    if (entry.isFile()) hash.update(join(entry.parentPath, entry.name)).update(readFileSync(join(entry.parentPath, entry.name)));
  }
  return hash.digest("hex");
};
const before = fingerprint();

const source = (...path) => readFileSync(join(import.meta.dirname, ...path), "utf8");
const update = (version, changes = {}, engine = ENGINE) => ({
  version,
  engine,
  files: {
    "package.json": '{"type":"module"}',
    "main.js": source("main.js"),
    "releases.js": source("releases.js"),
    "page/index.html": source("..", "dist", "index.html").replace("<h1>Variax Editor</h1>", `<h1>Test ${version}</h1>`),
    ...changes,
  },
});
const until = async (what, check) => {
  let last;
  for (let i = 0; i < 100; i++) {
    last = await check().catch((error) => error);
    if (last === true) return void console.log(`ok  ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail(`${what}: ${last}`);
};

/** Opens the app, checks which version runs, and offers it a release. */
async function session(expected, { offer, bytes, says, asks, notice } = {}) {
  const app = await _electron.launch(launch);
  const page = await app.firstWindow();
  await until(`${expected} runs`, async () => (await page.textContent("h1")) === (expected === "the installed version" ? "Variax Editor" : `Test ${expected}`));
  await until("  and is marked as working", async () => (readStarts()[expected] ?? 0) === 0);
  if (expected === "the installed version" && offer) await page.click("#theme"); // to light, before the first update
  else await until("  and keeps the user's choices", async () => (await page.evaluate(() => document.documentElement.dataset.theme)) === "light");
  if (notice) await until(`  and says "${notice}"`, async () => (await page.textContent("#update")).includes(notice));
  if (offer) {
    await app.evaluate(({ net, dialog, shell, Menu }, { version, base64 }) => {
      const url = `https://github.com/blaiselnelson/variax-editor/releases/download/v${version}/Variax-Editor-${version}`;
      const body = { tag_name: `v${version}`, assets: [{ browser_download_url: `${url}.dmg` }, { browser_download_url: `${url}.update` }] };
      net.fetch = async (address) =>
        address.endsWith("/latest") ? new Response(JSON.stringify(body)) : new Response(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
      globalThis.messages = [];
      globalThis.opened = [];
      shell.openExternal = async (url) => void globalThis.opened.push(url);
      dialog.showMessageBox = async (_window, { message }) => (globalThis.messages.push(message), { response: 0 });
      Menu.getApplicationMenu().getMenuItemById("check-for-update").click();
    }, { version: offer, base64: Buffer.from(bytes).toString("base64") });
    if (says) await until(`  ${offer} is offered: "${says}"`, async () => (await page.textContent("#update")).includes(says));
    if (says?.includes("can't")) {
      await page.click("#update-link");
      await until("  and its button downloads the .dmg", async () => (await app.evaluate(() => globalThis.opened.join())).endsWith(`/v${offer}/Variax-Editor-${offer}.dmg`));
    }
    if (asks) await until(`  ${offer} is refused: "${asks}"`, async () => (await app.evaluate(() => globalThis.messages.join())).includes(asks));
    assert.equal(await page.textContent("h1"), expected === "the installed version" ? "Variax Editor" : `Test ${expected}`, "the running app is left alone");
  }
  await app.close();
}
function readStarts() {
  try {
    return JSON.parse(readFileSync(join(work, "profile", "updates", "failed-starts.json"), "utf8"));
  } catch {
    return {};
  }
}
const signed = (content) => signUpdate(content, ours.privateKey);

await session("the installed version", { offer: "90.0.0", bytes: signed(update("90.0.0")), says: "starts the next time" });

const forged = signUpdate(update("91.0.0"), theirs.privateKey);
await session("90.0.0", { notice: "updated to version 90.0.0", offer: "91.0.0", bytes: forged, asks: "isn't signed by this project" });
const altered = Buffer.from(signed(update("91.0.0")));
altered[altered.length - 20] ^= 1;
await session("90.0.0", { offer: "91.0.0", bytes: altered, asks: "isn't signed by this project" });
await session("90.0.0", { offer: "91.0.0", bytes: signed(update("89.0.0")), asks: "isn't newer" });
await session("90.0.0", { offer: "91.0.0", bytes: signed(update("91.0.0", {}, ENGINE + 1)), says: "can't install itself" });

await session("90.0.0", { offer: "92.0.0", bytes: signed(update("92.0.0", { "main.js": "throw new Error('broken on purpose')" })), says: "starts the next time" });
await session("90.0.0");
await session("90.0.0");
assert.equal(readStarts()["92.0.0"], 2, "a broken version is tried twice, then given up");
await session("90.0.0", { offer: "92.0.0", bytes: signed(update("92.0.0", { "main.js": "throw new Error('broken on purpose')" })), says: "can't install itself" });
await session("90.0.0", { offer: "93.0.0", bytes: signed(update("93.0.0")), says: "starts the next time" });
await session("93.0.0");

// Damage on the disk, not only on the way.
writeFileSync(join(work, "profile", "updates", "newest.update"), altered);
await session("90.0.0");
writeFileSync(join(work, "profile", "updates", "previous.update"), "nonsense");
await session("the installed version");

assert.equal(fingerprint(), before);
console.log("ok  the installed app itself never changed");
if (bundle) execFileSync("codesign", ["--verify", "--deep", "--strict", "--verbose=2", bundle], { stdio: "inherit" });

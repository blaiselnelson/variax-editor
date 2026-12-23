/**
 * Starts the app and checks what differs from the page in a browser. Pass the
 * built app's program to test that, or nothing to test main.js.
 * No guitar is needed, so this proves nothing about talking to a real one.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";

const [program, screenshot] = process.argv.slice(2);
const downloads = mkdtempSync(join(tmpdir(), "variax-"));
const profile = `--user-data-dir=${join(downloads, "profile")}`;
const extra = process.platform === "linux" ? ["--no-sandbox"] : [];
const app = await _electron.launch(
  program ? { executablePath: program, args: [profile, ...extra] } : { args: [import.meta.dirname, profile, ...extra] },
);
const page = await app.firstWindow();
page.setDefaultTimeout(20_000);
page.on("pageerror", (error) => assert.fail(error));

/** Answers the app's own dialogs, and counts them. */
const answerDialogs = (button) =>
  app.evaluate(({ dialog }, response) => {
    globalThis.asked = 0;
    dialog.showMessageBox = async () => (globalThis.asked++, { response });
    dialog.showMessageBoxSync = () => (globalThis.asked++, response);
  }, button);
const asked = () => app.evaluate(() => globalThis.asked);
const clickMenu = (id) =>
  app.evaluate(({ Menu }, item) => Menu.getApplicationMenu().getMenuItemById(item).click(), id);
const isTicked = (id) => app.evaluate(({ Menu }, item) => Menu.getApplicationMenu().getMenuItemById(item).checked, id);
const until = async (what, check) => {
  for (let i = 0; i < 100; i++) {
    if (await check().catch(() => false)) return void console.log(`ok  ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail(what);
};
const seen = (selector) => () => page.locator(selector).isVisible();
const status = (text) => async () => (await page.textContent("#status")).includes(text);

await app.evaluate(({ app: electron }, folder) => electron.setPath("downloads", folder), downloads);
console.log(await app.evaluate(() => `${process.platform} ${process.arch}, Electron ${process.versions.electron}`));

await until("the page loads, with storing off", async () => (await seen("#write-state")()) && !(await seen("#writes-on")()));
assert.ok(await page.evaluate(() => isSecureContext && "usb" in navigator), "WebUSB is available");
await page.click("#connect");
await until("connecting without an interface says so", status("No interface chosen"));

const chosen = await app.evaluate(({ session }) => {
  const pick = (deviceList) =>
    new Promise((resolve) => session.defaultSession.emit("select-usb-device", { preventDefault() {} }, { deviceList }, resolve));
  const other = { deviceId: "other", vendorId: 0x0e41, productId: 1 };
  return Promise.all([pick([other, { deviceId: "variax", vendorId: 0x0e41, productId: 0x534d }]), pick([other])]);
});
assert.deepEqual(chosen.map((id) => id ?? null), ["variax", null]);
console.log("ok  only the Variax interface is ever chosen");

await answerDialogs(0);
await clickMenu("untested-storing");
await until("storing stays off when the warning is cancelled", async () =>
  (await asked()) === 1 && !(await isTicked("untested-storing")) && !(await seen("#writes-on")()));
await clickMenu("demo");
await until("the simulated guitar can be chosen", seen("#simulated"));
await answerDialogs(1);
await clickMenu("untested-storing");
await until("storing is on after accepting the warning", async () => (await isTicked("untested-storing")) && (await seen("#writes-on")()));
await until("both options work together", seen("#simulated"));

await page.click("#connect");
await until("the simulated guitar connects", status("Connected"));
await page.click("#backup");
await until("a backup is read", status("Backup saved"));
const files = () => readdirSync(downloads).filter((name) => name.endsWith(".json"));
await until("the backup is in Downloads", async () => files().length === 1);
assert.equal(JSON.parse(readFileSync(join(downloads, files()[0]), "utf8")).presets.length, 60);
await page.click("#save");
await until("saving again keeps the first file", async () => files().length === 2);
await until("the store button is there", seen("#action-store-on-guitar-untested-"));

await page.fill("#name", "Changed");
await page.press("#name", "Enter");
await until("a preset can be edited", async () => (await page.textContent("#document-title")).includes("unsaved"));
if (screenshot) writeFileSync(screenshot, await page.screenshot());
await answerDialogs(0);
await clickMenu("demo");
await until("unsaved changes are kept when asked", async () =>
  (await asked()) === 1 && (await isTicked("demo")) && (await page.inputValue("#name")) === "Changed");
await answerDialogs(1);
await clickMenu("demo");
await until("or discarded", async () => !(await seen("#simulated")()) && !(await isTicked("demo")));

/** Replaces GitHub's answer. Nothing is really opened in a browser. */
const answerUpdateCheck = (answer) =>
  app.evaluate(({ net, shell }, reply) => {
    globalThis.opened = [];
    shell.openExternal = async (url) => void globalThis.opened.push(url);
    net.fetch = async () => {
      if (!reply) throw new Error("offline");
      return new Response(JSON.stringify(reply.body), { status: reply.status });
    };
  }, answer);
const release = (version) => {
  const url = `https://github.com/blaiselnelson/variax-editor/releases/download/v${version}/Variax-Editor-${version}.dmg`;
  return { status: 200, body: { tag_name: `v${version}`, assets: [{ browser_download_url: url }] } };
};
for (const [what, answer] of [["offline", null], ["nothing released", { status: 404, body: {} }], ["an older release", release("0.0.9")]]) {
  await answerUpdateCheck(answer);
  await answerDialogs(0);
  await clickMenu("check-for-update");
  await until(`update check, ${what}: says so when asked, without a notice`, async () => (await asked()) === 1 && !(await seen("#update")()));
}
await answerUpdateCheck(release("99.0.0"));
await clickMenu("check-for-update");
await until("a newer version shows a notice", async () => (await page.textContent("#update")).includes("99.0.0") && (await seen("#update")()));
await page.click("#update-download");
await until("its button opens the .dmg in the browser", async () =>
  (await app.evaluate(() => globalThis.opened)).join() === release("99.0.0").body.assets[0].browser_download_url);
await page.evaluate(() => window.open("https://example.com/"));
assert.equal(await app.evaluate(() => globalThis.opened.length), 1, "no other address opens");
if (screenshot) writeFileSync(screenshot.replace(".png", "-update.png"), await page.screenshot());
await page.click("#update-later");
await until("the notice can be put away", async () => !(await seen("#update")()));

await page.click("#theme");
await app.close();
const again = await _electron.launch(
  program ? { executablePath: program, args: [profile, ...extra] } : { args: [import.meta.dirname, profile, ...extra] },
);
const next = await again.firstWindow();
await next.waitForSelector("#theme");
assert.equal(await next.evaluate(() => document.documentElement.dataset.theme), "light");
assert.equal(await next.isVisible("#writes-on"), false);
await again.close();
console.log("ok  after a restart, light mode is remembered and storing is off");

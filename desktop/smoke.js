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
await until("the editor is open from the start, with demo presets", async () =>
  (await seen("#demo")()) && (await seen("#picture, .stage")()) && (await page.locator("#preset-list button").count()) === 60);
await until("every body and pickup can be tried", async () =>
  (await page.locator("#bodies .tile:enabled").count()) === 24 && (await page.locator("#pickup-parts .tile:enabled").count()) === 34);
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

await page.click("#setup summary");
await page.getByText("try a simulated guitar").click();
await until("the link in the help starts the simulated guitar", async () => (await seen("#simulated")()) && (await isTicked("demo")));
await clickMenu("demo");
await until("and the menu ends it", async () => !(await seen("#simulated")()) && !(await isTicked("demo")));

await answerDialogs(0);
await clickMenu("untested-storing");
await until("storing stays off when the warning is cancelled", async () =>
  (await asked()) === 1 && !(await isTicked("untested-storing")) && !(await seen("#writes-on")()));
await clickMenu("demo");
await clickMenu("demo");
await clickMenu("demo");
await until("the simulated guitar can be chosen, also in a hurry", async () => (await seen("#simulated")()) && (await isTicked("demo")));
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

await page.click("#labelling");
await page.fill("#body-10601-label", "My banjo");
await page.press("#body-10601-label", "Enter");
await page.click("#labelling");
await until("a body can get its own label", async () => (await page.textContent("#body-10601")) === "My banjo");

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

await page.click("#theme");
await page.evaluate(() => localStorage.clear()); // some starts find it empty: see src/app/storage.ts
await app.close();
const again = await _electron.launch(
  program ? { executablePath: program, args: [profile, ...extra] } : { args: [import.meta.dirname, profile, ...extra] },
);
const next = await again.firstWindow();
await next.waitForSelector("#theme");
await until("after a restart, light mode and labels are remembered", async () =>
  (await next.evaluate(() => document.documentElement.dataset.theme)) === "light" && (await next.textContent("#body-10601")) === "My banjo");
assert.equal(await next.isVisible("#writes-on"), false);
await again.close();
console.log("ok  and storing is off again");

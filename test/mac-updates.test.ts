import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain JavaScript, for the Mac app
import { isReleaseLink, latestRelease, releasePage } from "../desktop/releases.js";
// @ts-expect-error plain JavaScript, for the Mac app
import { isNewer, openUpdate, signUpdate } from "../desktop/signed.js";

const BASE = "https://github.com/blaiselnelson/variax-editor/releases/download/v0.10.0/Variax-Editor-0.10.0";
const github = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });
const release = (...urls: string[]) => github({ tag_name: "v0.10.0", assets: urls.map((url) => ({ browser_download_url: url })) });

describe("finding a release", () => {
  it("compares version numbers as numbers", () => {
    expect(isNewer("v0.10.0", "0.9.9")).toBe(true);
    expect(isNewer("1.0.0", "0.9.9")).toBe(true);
    for (const other of ["0.9.9", "0.9.8", "0.8.10", "latest", "v1.0", undefined]) expect(isNewer(other, "0.9.9")).toBe(false);
  });

  it("finds the .dmg and the update", async () => {
    expect(await latestRelease(release(`${BASE}.dmg`, `${BASE}.update`))).toEqual({ version: "0.10.0", dmg: `${BASE}.dmg`, update: `${BASE}.update` });
    expect(await latestRelease(github({}, 404))).toBeNull();
    await expect(latestRelease(github({}, 403))).rejects.toThrow("403");
  });

  it("only accepts addresses of this project", async () => {
    expect(isReleaseLink(`${BASE}.dmg`)).toBe(true);
    expect(isReleaseLink(releasePage("0.10.0"))).toBe(true);
    for (const url of [
      "https://example.com/a.dmg",
      "https://github.com/blaiselnelson/variax-editor.evil/releases/download/a.dmg",
      "https://github.com/blaiselnelson/variax-editor/releases/download/../../../../other/a.dmg",
    ]) {
      expect(isReleaseLink(url)).toBe(false);
      expect((await latestRelease(release(url))).dmg).toBeUndefined();
    }
  });
});

describe("a signed update", () => {
  const pair = () =>
    generateKeyPairSync("ec", {
      namedCurve: "prime256v1",
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "sec1", format: "pem" },
    });
  const { publicKey, privateKey } = pair();
  const update = { version: "1.2.3", engine: 1, files: { "main.js": "code", "page/index.html": "page" } };

  it("opens with the right key only", () => {
    const file = signUpdate(update, privateKey);
    expect(openUpdate(file, publicKey)).toEqual(update);
    expect(() => openUpdate(file, pair().publicKey)).toThrow("isn't signed");
  });

  it("is refused after any change", () => {
    const file = signUpdate(update, privateKey);
    for (const at of [0, file.indexOf("\n") + 5, file.length - 1]) {
      const changed = Buffer.from(file);
      changed[at]! ^= 1;
      expect(() => openUpdate(changed, publicKey)).toThrow();
    }
    for (const other of ["", "\n", JSON.stringify(update), `\n${JSON.stringify(update)}`]) {
      expect(() => openUpdate(Buffer.from(other), publicKey)).toThrow("isn't signed");
    }
  });

  it("can't write outside its folder or leave out the program", () => {
    for (const files of [{ "main.js": "", "../boot.js": "" }, { "main.js": "", "/tmp/a.js": "" }, { "page/index.html": "" }]) {
      expect(() => openUpdate(signUpdate({ ...update, files }, privateKey), publicKey)).toThrow("incomplete");
    }
  });
});

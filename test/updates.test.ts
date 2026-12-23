import { describe, expect, it } from "vitest";
// @ts-expect-error plain JavaScript, for the Mac app
import { findUpdate, isDownload, isNewer } from "../desktop/updates.js";

const DOWNLOAD = "https://github.com/blaiselnelson/variax-editor/releases/download/v0.10.0/Variax-Editor-0.10.0.dmg";
const github = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });
const release = (url: string, tag = "v0.10.0") => github({ tag_name: tag, assets: [{ browser_download_url: url }] });

describe("the Mac app's update check", () => {
  it("compares version numbers as numbers", () => {
    expect(isNewer("v0.10.0", "0.9.9")).toBe(true);
    expect(isNewer("1.0.0", "0.9.9")).toBe(true);
    for (const other of ["0.9.9", "0.9.8", "0.8.10", "latest", "v1.0", undefined]) expect(isNewer(other, "0.9.9")).toBe(false);
  });

  it("finds a newer version and its .dmg", async () => {
    expect(await findUpdate("0.2.0", release(DOWNLOAD))).toEqual({ version: "0.10.0", url: DOWNLOAD });
    expect(await findUpdate("0.10.0", release(DOWNLOAD))).toBeNull();
    expect(await findUpdate("0.2.0", github({}, 404))).toBeNull();
    expect(await findUpdate("0.2.0", github({ tag_name: "v0.10.0" }))).toBeNull();
  });

  it("fails when GitHub can't be asked", async () => {
    await expect(findUpdate("0.2.0", github({}, 403))).rejects.toThrow("403");
  });

  it("only accepts downloads from this project", async () => {
    expect(isDownload(DOWNLOAD)).toBe(true);
    for (const url of [
      "https://example.com/a.dmg",
      "https://github.com/blaiselnelson/variax-editor.evil/releases/download/a.dmg",
      "https://github.com/blaiselnelson/variax-editor/releases/download/../../../../other/a.dmg",
    ]) {
      expect(isDownload(url)).toBe(false);
      expect(await findUpdate("0.2.0", release(url))).toBeNull();
    }
  });
});

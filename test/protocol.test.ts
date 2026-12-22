import { describe, expect, it } from "vitest";
import capture from "./fixtures/workbench-capture.json";
import { fromHex, pack7, textToWords, toHex, unpack7, wordsToText } from "../src/protocol/bytes";
import { assertReadOnly, isReadOnly } from "../src/protocol/guard";
import { SESSION_ON, identityRequest, modelRequest, presetRequests, stringLevelsRequest, tuningRequest } from "../src/protocol/messages";
import { formatTuning, slotPosition } from "../src/protocol/models";
import { SysexParser } from "../src/protocol/sysex-parser";

describe("against a real Workbench HD capture", () => {
  it("asks for the knob tunings with the same bytes", () => {
    expect(capture.tuningRequests).toHaveLength(11);
    capture.tuningRequests.forEach((hex, i) => expect(toHex(tuningRequest(i + 1).bytes)).toBe(hex));
  });

  it("reads the names and tunings a JTV-59 replied with", () => {
    const tunings = capture.tuningReplies.map((hex, i) => tuningRequest(i + 1).parse(fromHex(hex))!);
    expect(tunings.map((t) => t.name)).toEqual([
      "STANDARD", "DROP D", "HALF DOWN", "DROP Db", "ONE DOWN", "DADGAD",
      "OPEN D", "BLUES", "RESO", "OPEN A", "BARITONE",
    ]);
    expect(formatTuning(tunings[5]!.semitones)).toBe("D A D G A D");
    expect(formatTuning(tunings[8]!.semitones)).toBe("G B D G B D");
  });

  it("ignores a reply for another slot", () => {
    expect(tuningRequest(2).parse(fromHex(capture.tuningReplies[0]!))).toBeNull();
  });

  it("blocks every write Workbench HD sent", () => {
    expect(capture.writes.length).toBeGreaterThan(0);
    for (const hex of capture.writes) expect(isReadOnly(fromHex(hex))).toBe(false);
  });
});

describe("messages", () => {
  // Request bytes documented by VariaxWorkbench, docs/reference/jtv-wire-transactions.md
  it("reads a preset in the four pieces Workbench HD uses", () => {
    expect(presetRequests(0).map((r) => toHex(r.bytes))).toEqual([
      "f000010c0705210000000000000002030300" + "0000f7",
      "f000010c0705210003030300000005060600" + "0000f7",
      "f000010c0705210006060600000008090900" + "0000f7",
      "f000010c070521000909090000000b0c0c00" + "0000f7",
    ]);
  });

  it("reads the identity of firmware 2.23", () => {
    const reply = fromHex("F0 7E 7F 06 02 00 01 0C 07 00 05 00 30 32 32 33 F7");
    expect(identityRequest.parse(reply)).toEqual({ versionDigits: "0223", version: "2.23" });
  });

  it("does not take a notice or acknowledgement for the guitar type", () => {
    expect(modelRequest.parse(fromHex("F0 00 01 0C 07 05 01 F7"))).toBe(1);
    expect(modelRequest.parse(fromHex("F0 00 01 0C 07 05 71 F7"))).toBeNull();
    expect(modelRequest.parse(fromHex("F0 00 01 0C 07 05 28 F7"))).toBeNull();
  });

  it("rejects slots that don't exist", () => {
    for (const slot of [-1, 60, 127, 1.5]) expect(() => presetRequests(slot)).toThrow(RangeError);
    for (const slot of [0, 12]) expect(() => tuningRequest(slot)).toThrow(RangeError);
  });
});

describe("read-only guard", () => {
  it("allows only what the app needs", () => {
    for (const bytes of [identityRequest.bytes, SESSION_ON, modelRequest.bytes, stringLevelsRequest.bytes]) {
      expect(isReadOnly(bytes)).toBe(true);
    }
  });

  it.each([
    ["store a preset", "F0 00 01 0C 07 05 61 00 F7"],
    ["change the guitar type", "F0 00 01 0C 07 05 18 55 01 F7"],
    ["save string levels", "F0 00 01 0C 07 05 56 F7"],
    ["on-the-fly tuning", "F0 00 01 0C 07 05 52 04 00 00 00 00 00 00 00 00 00 00 00 00 F7"],
    ["read an unlisted range", "F0 00 01 0C 07 05 21 00 00 00 00 00 00 00 00 01 00 00 00 00 F7"],
    ["select a preset", "C0 05"],
    ["a write hidden after a read", "F0 00 01 0C 07 05 57 F7 F0 00 01 0C 07 05 61 00 F7"],
    ["nothing", ""],
  ])("blocks: %s", (_name, hex) => {
    expect(() => assertReadOnly(fromHex(hex))).toThrow(/Blocked/);
  });

  it("blocks every other command number", () => {
    const used = new Set([0x18, 0x1b, 0x21, 0x2a, 0x57]);
    for (let command = 0; command < 0x80; command++) {
      for (const tail of [[], [0], [1], [0, 0]]) {
        const message = Uint8Array.from([0xf0, 0, 1, 0x0c, 7, 5, command, ...tail, 0xf7]);
        if (!used.has(command)) expect(isReadOnly(message)).toBe(false);
      }
    }
  });
});

describe("encodings", () => {
  it("unpacks the published 8-to-7 example", () => {
    expect(toHex(unpack7(fromHex("39 34 37 00 00 00 00 70"), 3))).toBe("b9b4b7");
    expect(toHex(unpack7(fromHex("68 21 3E 00 00 00 00 30"), 3))).toBe("68a1be");
  });

  it("round-trips every byte value", () => {
    const data = Uint8Array.from({ length: 819 }, (_, i) => (i * 31) & 0xff);
    expect(pack7(data).every((b) => b < 0x80)).toBe(true);
    expect(unpack7(pack7(data), 819)).toEqual(data);
  });

  it("round-trips names", () => {
    expect(textToWords("DROP D").slice(0, 2)).toEqual([0x44524f, 0x502044]);
    expect(wordsToText(textToWords("DROP D"))).toBe("DROP D");
  });

  it("finds SysEx across packets and between other MIDI", () => {
    const parser = new SysexParser();
    expect(parser.feed(fromHex("B0 07 40 F0 00 01"))).toEqual([]);
    expect(parser.feed(fromHex("FE 0C F7 C0 04 01 F7")).map((m) => toHex(m))).toEqual(["f000010cf7"]);
    expect(parser.feed(fromHex("F0 01 C0 04 F0 02 F7")).map((m) => toHex(m))).toEqual(["f002f7"]);
  });

  it("maps slots to the model knob", () => {
    expect(slotPosition(0)).toEqual({ bank: 0, pickup: 5 });
    expect(slotPosition(14)).toEqual({ bank: 2, pickup: 1 });
    expect(slotPosition(59)).toEqual({ bank: 11, pickup: 1 });
  });

  it("shows part-semitone tunings as numbers", () => {
    expect(formatTuning([-0.5, 0, 0, 0, 0, 1])).toBe("-0.5 0 0 0 0 +1");
  });
});

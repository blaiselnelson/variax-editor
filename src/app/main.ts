import "./style.css";
import { backupFilename, createBackup, parseBackup } from "../backup";
import { Guitar } from "../device/guitar";
import { SimulatedGuitar } from "../device/simulator";
import { openVariaxInterface, webUsbAvailable } from "../device/webusb";
import { toHex } from "../protocol/bytes";
import type { KnobTuning } from "../protocol/messages";
import { bankNames, formatTuning, modelName, slotPosition } from "../protocol/models";
import { summarizePreset, type PresetSummary } from "../protocol/preset";

const simulate = new URLSearchParams(location.search).has("demo");

function element<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}
const connectButton = element<HTMLButtonElement>("connect");
const backupButton = element<HTMLButtonElement>("backup");
const cancelButton = element<HTMLButtonElement>("cancel");
const disconnectButton = element<HTMLButtonElement>("disconnect");
const openButton = element<HTMLButtonElement>("open");
const logButton = element<HTMLButtonElement>("save-log");
const fileInput = element<HTMLInputElement>("file");
const progress = element<HTMLProgressElement>("progress");
const statusLine = element("status");

let guitar: Guitar | null = null;
let cancelBackup: AbortController | null = null;
let traffic: string[] = [];

function setStatus(text: string, isError = false): void {
  statusLine.textContent = text;
  statusLine.classList.toggle("error", isError);
}

function showError(error: unknown): void {
  note(`error: ${String(error)}`);
  setStatus(error instanceof Error ? error.message : String(error), true);
}

function note(line: string): void {
  traffic.push(`${(performance.now() / 1000).toFixed(3)}  ${line}`);
  logButton.hidden = false;
}

function updateButtons(busy: boolean): void {
  connectButton.hidden = guitar !== null;
  backupButton.hidden = guitar === null;
  disconnectButton.hidden = guitar === null;
  cancelButton.hidden = cancelBackup === null;
  progress.hidden = cancelBackup === null;
  for (const button of [connectButton, backupButton, disconnectButton, openButton]) button.disabled = busy;
}

function row(cells: string[], className = ""): HTMLTableRowElement {
  const tr = document.createElement("tr");
  tr.className = className;
  for (const text of cells) tr.insertCell().textContent = text;
  return tr;
}

function showGuitar(modelType: number | null, version: string, tunings: KnobTuning[]): void {
  element("setup").hidden = true;
  element("guitar").hidden = false;
  element("guitar-name").textContent = modelName(modelType);
  element("guitar-detail").textContent = version;
  element("tunings").replaceChildren(
    ...tunings.map((t) => row([String(t.slot), t.name, formatTuning(t.semitones)])),
  );
  element("presets").hidden = true;
  element("preset-rows").replaceChildren();
}

function addPreset(modelType: number | null, slot: number, preset: PresetSummary): void {
  const { bank, pickup } = slotPosition(slot);
  const tr = row(
    [
      pickup === 5 ? bankNames(modelType)[bank]! : "",
      String(pickup),
      preset.name,
      preset.tuningOn ? formatTuning(preset.semitones) : "Off",
      preset.pitchShift ? "On" : "Off",
    ],
    pickup === 5 ? "bank" : "",
  );
  if (!preset.checksumOk) {
    tr.cells[2]!.textContent = `${preset.name} (checksum doesn't match)`;
    tr.cells[2]!.className = "bad";
  }
  element("presets").hidden = false;
  element("preset-rows").append(tr);
}

function download(filename: string, text: string, type: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

async function disconnect(): Promise<void> {
  const closing = guitar;
  guitar = null;
  await closing?.close().catch(() => {});
  updateButtons(false);
}

async function connect(): Promise<void> {
  traffic = [];
  updateButtons(true);
  setStatus("Connecting…");
  try {
    const transport = simulate ? new SimulatedGuitar({ replyDelayMs: 5 }) : await openVariaxInterface();
    guitar = await Guitar.connect(transport, (direction, message) =>
      note(`${direction === "out" ? ">>" : "<<"} ${toHex(message, " ")}`),
    );
    const { modelType, identity, tunings } = guitar.info;
    showGuitar(modelType, `Reported version ${identity.version}`, tunings);
    setStatus("Connected.");
  } catch (error) {
    // Closing the browser's device picker without choosing is not a fault.
    if (error instanceof DOMException && error.name === "NotFoundError") {
      setStatus("No interface chosen. If the list was empty, check the USB cable to the Variax interface.");
    } else {
      showError(error);
    }
  }
  updateButtons(false);
}

async function backUp(): Promise<void> {
  const source = guitar;
  if (!source) return;
  const { modelType } = source.info;
  cancelBackup = new AbortController();
  progress.value = 0;
  element("preset-rows").replaceChildren();
  updateButtons(true);
  setStatus("Reading presets…");
  try {
    const contents = await source.readAll((slot, data) => {
      progress.value = slot + 1;
      setStatus(`Read ${slot + 1} of 60 presets`);
      addPreset(modelType, slot, summarizePreset(data));
    }, cancelBackup.signal);
    const backup = createBackup(source.info, contents, source.simulated, new Date());
    const text = JSON.stringify(backup, null, 1);
    parseBackup(text); // prove the file reads back before calling it a backup
    download(backupFilename(backup), text, "application/json");
    const bad = backup.presets.filter((p) => !p.checksumOk).length;
    if (bad) {
      setStatus(`Backup saved, but ${bad} of 60 presets failed their checksum. They are marked below.`, true);
    } else {
      const levels = backup.stringLevels ? "" : " The guitar didn't report its string levels, so those are missing.";
      setStatus(`Backup saved to your downloads. All 60 presets passed their checksums.${levels}`);
    }
  } catch (error) {
    if (cancelBackup.signal.aborted) {
      setStatus("Backup cancelled. No file was saved.");
    } else {
      showError(error);
      const reason = statusLine.textContent.replace(/\.$/, "");
      statusLine.textContent = `${reason}. No backup was saved. Save the connection log to see what happened.`;
      await disconnect();
    }
  }
  cancelBackup = null;
  updateButtons(false);
}

async function openBackup(file: File): Promise<void> {
  try {
    const backup = parseBackup(await file.text());
    await disconnect();
    const { modelType } = backup.guitar;
    showGuitar(modelType, `Backup from ${new Date(backup.createdAt).toLocaleString()}`, backup.knobTunings);
    for (const preset of backup.presets) addPreset(modelType, preset.slot, preset);
    setStatus(`Opened ${file.name}`);
  } catch (error) {
    showError(error);
  }
}

connectButton.addEventListener("click", () => void connect());
backupButton.addEventListener("click", () => void backUp());
cancelButton.addEventListener("click", () => cancelBackup?.abort());
disconnectButton.addEventListener("click", () => {
  void disconnect().then(() => setStatus("Disconnected."));
});
openButton.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => {
  const file = fileInput.files?.[0];
  fileInput.value = "";
  if (file) void openBackup(file);
});
logButton.addEventListener("click", () => {
  const stamp = new Date().toISOString().slice(0, 19).replaceAll(":", "");
  download(`variax-log-${stamp}.txt`, traffic.join("\n") + "\n", "text/plain");
});

element("simulated").hidden = !simulate;
if (!simulate && !webUsbAvailable()) {
  connectButton.disabled = true;
  openButton.disabled = false;
  setStatus("This browser can't reach USB devices. Open this page in Chrome or Edge on a computer.", true);
}

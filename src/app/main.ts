import "./style.css";
import { backupFilename, createBackup, parseBackup } from "../backup";
import { Guitar } from "../device/guitar";
import { SimulatedGuitar, simulatedPreset } from "../device/simulator";
import { openVariaxInterface, webUsbAvailable } from "../device/webusb";
import { toHex } from "../protocol/bytes";
import { PRESET_COUNT, type KnobTuning } from "../protocol/messages";
import { formatTuning, modelName } from "../protocol/models";
import { EditorDocument } from "../editor/document";
import { SoundLibrary, type Sounds } from "../editor/sound-library";
import { BODIES, PICKUPS } from "../editor/catalog";
import { factoryPresets, isFirmwareFile } from "../editor/firmware-file";
import { WorkbenchFile } from "../editor/workbench-preset";
import { GuitarPreset } from "../editor/guitar-preset";
import { EditorView } from "./editor-view";
import { LABELS_KEY } from "./labels";
import { readPhotos } from "./photos";
import { SavedTexts, savedSounds, savedWorkbenchFile, saveSounds, saveWorkbenchFile } from "./storage";
import { THEME_KEY, setUpThemeSwitch } from "./theme";
import { TUNINGS_KEY } from "./tunings";
import { setUpUpdateNotice } from "./update-notice";

const options = new URLSearchParams(location.search);
const simulate = options.has("demo");
/** Off unless asked for in the address: storing has never been tried on a real guitar. */
const storingEnabled = options.has("untested-storing");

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

const texts = new SavedTexts((error) => {
  note(`saving: ${String(error)}`);
  setStatus("Labels, tunings and light mode can't be kept here. They last until you close this.", true);
});
const editor = new EditorView({
  report: showError,
  changed: () => setStatus(""),
  storeAction,
}, texts);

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
  if (!simulate && !webUsbAvailable()) connectButton.disabled = true;
  element("editor").inert = busy;
}

function row(cells: string[], className = ""): HTMLTableRowElement {
  const tr = document.createElement("tr");
  tr.className = className;
  for (const text of cells) tr.insertCell().textContent = text;
  return tr;
}

function showGuitar(modelType: number | null, version: string, tunings: KnobTuning[]): void {
  element("guitar").hidden = false;
  element("guitar-name").textContent = modelName(modelType);
  element("guitar-detail").textContent = version;
  element("tunings").replaceChildren(
    ...tunings.map((t) => row([String(t.slot), t.name, formatTuning(t.semitones)])),
  );
}

function openDocument(doc: EditorDocument): void {
  element("demo").hidden = true;
  editor.open(doc);
  if (doc.backup && !doc.backup.simulated) void keepSounds(doc.ownSounds);
}

/** Something to edit from the start, without a guitar or a file. */
function openDemo(): void {
  const info = { modelType: 1, identity: { version: "", versionDigits: "" }, tunings: [] };
  const presets = Array.from({ length: PRESET_COUNT }, (_, slot) => simulatedPreset(slot));
  openDocument(EditorDocument.fromBackup(createBackup(info, { presets, stringLevels: null }, true, new Date()), "Demo presets"));
  element("demo").hidden = false;
}

/** Makes sounds available in every file from now on. False when they last only until the page closes. */
function keepSounds(sounds: Sounds): Promise<boolean> {
  return saveSounds(editor.addSounds(sounds)).then(
    () => true,
    (error) => (note(`saving sounds: ${String(error)}`), false),
  );
}

/** Editing work is only lost on purpose. */
function mayReplaceDocument(): boolean {
  return !editor.document?.unsaved || confirm("Your changes to the open file aren't saved. Discard them?");
}

function download(filename: string, data: string | Uint8Array<ArrayBuffer>, type: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([data], { type }));
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

async function disconnect(): Promise<void> {
  const closing = guitar;
  guitar = null;
  element("guitar").hidden = true;
  await closing?.close().catch(() => {});
  updateButtons(false);
  editor.render();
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
  if (!mayReplaceDocument()) return;
  cancelBackup = new AbortController();
  progress.value = 0;
  updateButtons(true);
  setStatus("Reading presets…");
  try {
    const contents = await source.readAll((slot) => {
      progress.value = slot + 1;
      setStatus(`Read ${slot + 1} of 60 presets`);
    }, cancelBackup.signal);
    const backup = createBackup(source.info, contents, source.simulated, new Date());
    const text = JSON.stringify(backup, null, 1);
    const doc = EditorDocument.fromBackup(parseBackup(text)); // proves the file reads back
    download(backupFilename(backup), text, "application/json");
    openDocument(doc);
    const bad = backup.presets.filter((p) => !p.checksumOk).length;
    if (bad) {
      setStatus(`Backup saved, but ${bad} of 60 presets failed their checksum. They are marked below.`, true);
    } else {
      const levels = backup.stringLevels ? "" : " The guitar didn't report its string levels, so those are missing.";
      const { bodies, pickups } = doc.ownSounds;
      setStatus(
        `Backup saved to your downloads. All 60 presets passed their checksums. They hold the sounds of ${bodies.length} ` +
          `of the ${BODIES.length} bodies and ${pickups.length} of the ${PICKUPS.length} pickups.${levels}`,
      );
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

async function openFile(file: File): Promise<void> {
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    if (SoundLibrary.recognises(data)) {
      const library = new SoundLibrary(data);
      const photos = readPhotos(data);
      editor.showPhotos(photos);
      const kept = (await keepSounds(library)) && (await saveWorkbenchFile(data).then(
        () => true,
        (error) => (note(`saving pictures: ${String(error)}`), false),
      ));
      setStatus(
        `Loaded ${library.bodies.length} bodies and ${library.pickups.length} pickups from Workbench HD. ` +
          (photos.bodies.size ? "The editor now shows its pictures too, and you can use the sounds in a backup. " : "You can now use them in a backup. ") +
          (kept ? "They are kept on this computer for next time." : "They couldn't be kept, so load the file again next time."),
      );
      return;
    }
    const firmware = isFirmwareFile(data);
    const doc = firmware
      ? EditorDocument.fromBackup(factoryPresets(data, new Date()), `Factory presets from ${file.name}`)
      : WorkbenchFile.recognises(data)
        ? EditorDocument.fromWorkbenchFile(file.name, data)
        : EditorDocument.fromBackup(parseBackup(new TextDecoder().decode(data)));
    if (!mayReplaceDocument()) return;
    openDocument(doc);
    setStatus(
      firmware
        ? "Opened the factory presets. Nothing is sent to a guitar. Their bodies and pickups can now go into your backup, and you can copy whole presets into it."
        : `Opened ${file.name}`,
    );
  } catch (error) {
    showError(error);
  }
}

async function restore(showTheme: () => void): Promise<void> {
  await texts.load([LABELS_KEY, TUNINGS_KEY, THEME_KEY]);
  showTheme();
  editor.render();
  const sounds = await savedSounds();
  if (sounds) editor.addSounds(sounds);
  const file = await savedWorkbenchFile();
  if (file) editor.showPhotos(readPhotos(file));
}

function saveCopy(): void {
  const doc = editor.document;
  if (!doc) return;
  const { filename, data } = doc.save();
  download(filename, data, typeof data === "string" ? "application/json" : "application/octet-stream");
  doc.markSaved();
  editor.render();
  setStatus(`Saved ${filename} to your downloads. The file you opened is unchanged.`);
}

function storeAction(doc: EditorDocument, slot: number): (() => void) | null {
  const target = guitar;
  const preset = doc.presets[slot];
  if (!storingEnabled || !target || !doc.backup || !(preset instanceof GuitarPreset) || preset.locked) return null;
  // Made-up presets must never reach a real guitar.
  if (doc.backup.simulated && !target.simulated) return null;
  if (!target.storableSlots.includes(slot)) return null;
  const { bank, pickup } = doc.location(slot);
  const place = `${bank}, pickup position ${pickup}`;
  return () => {
    if (!confirm(`Replace the preset stored at ${place} with "${preset.settings.name}"? This is untested.`)) return;
    updateButtons(true);
    setStatus("Storing…");
    target
      .storePreset(slot, preset.toBytes())
      .then(() => setStatus(`Stored "${preset.settings.name}" at ${place}, and read it back to check.`), showError)
      .finally(() => updateButtons(false));
  };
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
  if (file) void openFile(file);
});
logButton.addEventListener("click", () => {
  const stamp = new Date().toISOString().slice(0, 19).replaceAll(":", "");
  download(`variax-log-${stamp}.txt`, traffic.join("\n") + "\n", "text/plain");
});

element("save").addEventListener("click", saveCopy);
window.addEventListener("beforeunload", (event) => {
  if (editor.document?.unsaved) event.preventDefault();
});

openDemo();
void restore(setUpThemeSwitch(element("theme"), texts)).catch((error) => note(`restoring: ${String(error)}`));
setUpUpdateNotice(element("update"));
element("simulated").hidden = !simulate;
element("writes-on").hidden = !storingEnabled;
element("write-state").hidden = storingEnabled;
if (!simulate && !webUsbAvailable()) {
  connectButton.disabled = true;
  setStatus("This browser can't reach a guitar, but you can still open and edit files. To connect, use Chrome or Edge.");
}

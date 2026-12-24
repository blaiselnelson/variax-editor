/** What this browser or app remembers for next time: the user's sounds, labels, tunings and theme. */
import { SoundLibrary, type Sounds } from "../editor/sound-library";

const STORE = "files";
const SOUNDS = "sounds";
/** The user's Workbench HD file, for its pictures. Version 0.3.1 kept its sounds only here. */
const WORKBENCH_FILE = "WB2Base.ast";

function finished<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function openStore(mode: IDBTransactionMode): Promise<IDBObjectStore> {
  const opening = indexedDB.open("variax-editor", 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore(STORE);
  return (await finished(opening)).transaction(STORE, mode).objectStore(STORE);
}

async function put(value: unknown, key: string): Promise<void> {
  const store = await openStore("readwrite");
  const written = new Promise<void>((resolve, reject) => {
    store.transaction.oncomplete = () => resolve();
    store.transaction.onabort = () => reject(store.transaction.error); // such as a full disk
  });
  store.put(value, key);
  await written;
}

/** Small texts to remember. Reading needs no waiting, so load them all first. */
export interface Texts {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export class SavedTexts implements Texts {
  private readonly texts = new Map<string, string>();
  private readonly failed: (error: unknown) => void;

  constructor(failed: (error: unknown) => void) {
    this.failed = failed;
  }

  get(key: string): string | null {
    return this.texts.get(key) ?? null;
  }
  set(key: string, value: string): void {
    this.texts.set(key, value);
    put(value, key).catch(this.failed);
  }

  /**
   * Up to version 0.4.0 these were in localStorage. About one start in 90,
   * Electron gives a page an empty localStorage although the data is still there.
   */
  async load(keys: readonly string[]): Promise<void> {
    const store = await openStore("readonly");
    const saved = await Promise.all(keys.map((key) => finished(store.get(key))));
    keys.forEach((key, i) => {
      if (typeof saved[i] === "string") return void this.texts.set(key, saved[i]);
      const old = localStorage.getItem(key);
      if (old !== null) this.set(key, old);
    });
  }
}

export async function saveSounds(sounds: Sounds): Promise<void> {
  await put({ bodies: sounds.bodies, pickups: sounds.pickups }, SOUNDS);
}

export async function savedSounds(): Promise<Sounds | null> {
  const store = await openStore("readonly");
  const [sounds, file] = await Promise.all([finished(store.get(SOUNDS)), finished(store.get(WORKBENCH_FILE))]);
  return sounds ?? (file ? new SoundLibrary(file) : null);
}

export async function saveWorkbenchFile(file: Uint8Array): Promise<void> {
  await put(file, WORKBENCH_FILE);
}

export async function savedWorkbenchFile(): Promise<Uint8Array | null> {
  return (await finished((await openStore("readonly")).get(WORKBENCH_FILE))) ?? null;
}

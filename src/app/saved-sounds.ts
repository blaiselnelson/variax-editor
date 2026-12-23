/** Keeps the sounds from the user's own guitar and files in this browser or app, for next time. */
import { SoundLibrary, type Sounds } from "../editor/sound-library";

const STORE = "files";
const SOUNDS = "sounds";
/** Version 0.3.1 kept a whole Workbench HD file instead. */
const OLD_FILE = "WB2Base.ast";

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

export async function saveSounds(sounds: Sounds): Promise<void> {
  const store = await openStore("readwrite");
  const written = new Promise<void>((resolve, reject) => {
    store.transaction.oncomplete = () => resolve();
    store.transaction.onabort = () => reject(store.transaction.error); // such as a full disk
  });
  store.put({ bodies: sounds.bodies, pickups: sounds.pickups }, SOUNDS);
  await written;
}

export async function savedSounds(): Promise<Sounds | null> {
  const store = await openStore("readonly");
  const [sounds, file] = await Promise.all([finished(store.get(SOUNDS)), finished(store.get(OLD_FILE))]);
  return sounds ?? (file ? new SoundLibrary(file) : null);
}

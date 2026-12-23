/** Keeps the user's own Workbench HD sound file in this browser or app, so it has to be opened only once. */
const STORE = "files";
const SOUNDS = "WB2Base.ast";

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

export async function saveSounds(file: Uint8Array): Promise<void> {
  const store = await openStore("readwrite");
  const written = new Promise<void>((resolve, reject) => {
    store.transaction.oncomplete = () => resolve();
    store.transaction.onabort = () => reject(store.transaction.error); // such as a full disk
  });
  store.put(file, SOUNDS);
  await written;
}

export async function savedSounds(): Promise<Uint8Array | null> {
  return (await finished((await openStore("readonly")).get(SOUNDS))) ?? null;
}

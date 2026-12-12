export type LocalProjectRecord = {
  id: string;
  name: string;
  file: File;
  meta: {
    duration: number;
    width: number;
    height: number;
    fps: number;
    has_audio: boolean;
    size: number;
  };
  analysis?: unknown;
  created: string;
};

const DB_NAME = "editmate-local-projects";
const STORE_NAME = "projects";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE_NAME, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(
        request.error ?? new Error("Could not open local project storage."),
      );
    request.onblocked = () =>
      reject(new Error("Local project storage is blocked by another tab."));
  });
}

export async function saveLocalProject(
  project: LocalProjectRecord,
): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(project);
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(tx.error ?? new Error("Could not save this project locally."));
    tx.onabort = () =>
      reject(tx.error ?? new Error("Local project save was aborted."));
  }).finally(() => db.close());
}

export async function loadLocalProjects(): Promise<LocalProjectRecord[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const request = tx.objectStore(STORE_NAME).getAll();
    request.onsuccess = () => resolve(request.result as LocalProjectRecord[]);
    request.onerror = () =>
      reject(request.error ?? new Error("Could not load local projects."));
    tx.oncomplete = () => db.close();
    tx.onerror = () => db.close();
  });
}

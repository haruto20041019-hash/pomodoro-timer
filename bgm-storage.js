const DB_NAME = 'pomodoro-bgm-db';
const DB_VERSION = 1;
const STORE_NAME = 'tracks';
const CUSTOM_KEY = 'custom-bgm';

function openBgmDatabase() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable'));
      return;
    }

    let request;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (error) {
      reject(error);
      return;
    }

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
  });
}

function runTransaction(mode, action) {
  return openBgmDatabase().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, mode);
        const store = tx.objectStore(STORE_NAME);
        let resultValue;

        try {
          const req = action(store);
          if (req) {
            req.onsuccess = () => {
              resultValue = req.result;
            };
          }
        } catch (error) {
          db.close();
          reject(error);
          return;
        }

        tx.oncomplete = () => {
          db.close();
          resolve(resultValue);
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error('IndexedDB transaction failed'));
        };
        tx.onabort = () => {
          db.close();
          reject(tx.error ?? new Error('IndexedDB transaction aborted'));
        };
      })
  );
}

export async function saveCustomBgmFile(file) {
  if (!file || typeof file.arrayBuffer !== 'function') {
    throw new Error('Invalid audio file');
  }

  const buffer = await file.arrayBuffer();
  const type = file.type || 'audio/mp4';
  const name = file.name || 'custom-audio';
  const size = typeof file.size === 'number' ? file.size : buffer.byteLength;
  const updatedAt = Date.now();

  const record = {
    buffer,
    name,
    type,
    size,
    updatedAt
  };

  await runTransaction('readwrite', (store) => store.put(record, CUSTOM_KEY));

  return {
    blob: new Blob([buffer], { type }),
    name,
    type,
    size,
    updatedAt
  };
}

export async function loadCustomBgm() {
  try {
    const record = await runTransaction('readonly', (store) => store.get(CUSTOM_KEY));
    if (!record || !(record.buffer instanceof ArrayBuffer)) {
      return null;
    }

    const type = record.type || 'audio/mp4';
    return {
      blob: new Blob([record.buffer], { type }),
      name: record.name || 'custom-audio',
      type,
      size: typeof record.size === 'number' ? record.size : record.buffer.byteLength,
      updatedAt: record.updatedAt || Date.now()
    };
  } catch {
    return null;
  }
}

export async function deleteCustomBgm() {
  try {
    await runTransaction('readwrite', (store) => store.delete(CUSTOM_KEY));
  } catch {
    // Ignore deletion errors when IndexedDB is unavailable
  }
}

export function formatFileSize(bytes) {
  const num = Number(bytes);
  if (!Number.isFinite(num) || num <= 0) {
    return '0 KB';
  }
  if (num < 1024 * 1024) {
    return `${Math.max(1, Math.round(num / 1024))} KB`;
  }
  return `${(num / (1024 * 1024)).toFixed(1)} MB`;
}

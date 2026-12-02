(() => {
  const DB_NAME = "MnemosyneDB";
  const DB_VERSION = 2;
  const STORE_NAME = "videos";

  let dbPromise = null;

  function openDatabase() {
    if (dbPromise) return dbPromise;

    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const database = event.target.result;

        let store;

        if (!database.objectStoreNames.contains(STORE_NAME)) {
          store = database.createObjectStore(STORE_NAME, { keyPath: "id" });
        } else {
          store = event.target.transaction.objectStore(STORE_NAME);
        }

        if (!store.indexNames.contains("title")) {
          store.createIndex("title", "title");
        }

        if (!store.indexNames.contains("channel")) {
          store.createIndex("channel", "channel.name");
        }

        if (!store.indexNames.contains("archived_at")) {
          store.createIndex("archived_at", "archived_at");
        }
      };

      request.onsuccess = () => {
        const database = request.result;

        database.onversionchange = () => {
          database.close();
          dbPromise = null;
        };

        resolve(database);
      };

      request.onerror = () => {
        dbPromise = null;
        reject(request.error);
      };
    });

    return dbPromise;
  }

  function runTransaction(mode, operation) {
    return openDatabase().then((database) => {
      return new Promise((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, mode);

        const store = transaction.objectStore(STORE_NAME);

        let result;

        try {
          result = operation(store);
        } catch (error) {
          transaction.abort();
          reject(error);
          return;
        }

        transaction.oncomplete = () => resolve(result?.result);
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () =>
          reject(transaction.error || new Error("Transaction aborted"));
      });
    });
  }

  function saveVideo(video) {
    return runTransaction("readwrite", (store) => store.put(video));
  }

  function getVideo(id) {
    return runTransaction("readonly", (store) => store.get(id));
  }

  function getAllVideos() {
    return runTransaction("readonly", (store) => store.getAll());
  }

  function deleteVideo(id) {
    return runTransaction("readwrite", (store) => store.delete(id));
  }

  globalThis.MnemosyneStorage = {
    openDatabase,
    saveVideo,
    getVideo,
    getAllVideos,
    deleteVideo,
  };
})();

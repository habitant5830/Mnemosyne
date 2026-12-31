(() => {
  const DB_NAME = "MnemosyneDB";
  const DB_VERSION = 5;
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
          store = database.createObjectStore(STORE_NAME, {
            keyPath: "id",
          });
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

        if (!database.objectStoreNames.contains("channels")) {
          database.createObjectStore("channels", {
            keyPath: "id",
          });
        }

        if (!database.objectStoreNames.contains("privacy_stats")) {
          database.createObjectStore("privacy_stats", {
            keyPath: "id",
          });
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

  function runTransaction(storeName, mode, operation) {
    return openDatabase().then((database) => {
      return new Promise((resolve, reject) => {
        const transaction = database.transaction(storeName, mode);
        const store = transaction.objectStore(storeName);
        let result;

        try {
          result = operation(store);
        } catch (error) {
          transaction.abort();
          reject(error);
          return;
        }

        transaction.oncomplete = () => resolve(result?.result);
        transaction.onerror = () =>
          reject(transaction.error || new Error("Transaction failed"));
        transaction.onabort = () =>
          reject(transaction.error || new Error("Transaction aborted"));
      });
    });
  }

  function saveVideo(video) {
    return runTransaction(STORE_NAME, "readwrite", (store) => store.put(video));
  }

  function getVideo(id) {
    return runTransaction(STORE_NAME, "readonly", (store) => store.get(id));
  }

  function getAllVideos() {
    return runTransaction(STORE_NAME, "readonly", (store) => store.getAll());
  }

  function deleteVideo(id) {
    return runTransaction(STORE_NAME, "readwrite", (store) => store.delete(id));
  }

  // Add a video to Watch Later.
  function addToWatchLater(id) {
    return getVideo(id).then((video) => {
      if (!video) return false;

      video.watch_later = true;
      return saveVideo(video);
    });
  }

  // Remove a video from Watch Later without deleting it.
  function removeFromWatchLater(id) {
    return getVideo(id).then((video) => {
      if (!video) return false;

      video.watch_later = false;
      return saveVideo(video);
    });
  }

  function hasValue(value) {
    if (value === null || value === undefined) return false;

    if (typeof value === "string") {
      return value.trim().length > 0;
    }

    if (Array.isArray(value)) {
      return value.length > 0;
    }

    if (typeof value === "object") {
      return Object.keys(value).length > 0;
    }

    return true;
  }

  function mergeArrays(current = [], backup = []) {
    const result = [...current];
    const existing = new Set(result.map((item) => JSON.stringify(item)));

    for (const item of backup) {
      const key = JSON.stringify(item);

      if (!existing.has(key)) {
        result.push(item);
        existing.add(key);
      }
    }

    return result;
  }

  function earliestDate(a, b) {
    if (!a) return b;
    if (!b) return a;

    return new Date(a) <= new Date(b) ? a : b;
  }

  function latestDate(a, b) {
    if (!a) return b;
    if (!b) return a;

    return new Date(a) >= new Date(b) ? a : b;
  }

  function mergeVideo(existing, backup) {
    const merged = {
      ...backup,
      ...existing,
    };

    // Fill missing fields without replacing existing information.
    for (const [key, value] of Object.entries(backup)) {
      if (!hasValue(existing[key])) {
        merged[key] = value;
      }
    }

    // Merge channel metadata.
    if (
      existing.channel &&
      typeof existing.channel === "object" &&
      backup.channel &&
      typeof backup.channel === "object"
    ) {
      merged.channel = {
        ...backup.channel,
        ...existing.channel,
      };
    }

    // Preserve annotations already present in the current archive.
    const annotationFields = ["notes", "main_argument", "critical_response"];

    for (const field of annotationFields) {
      merged[field] = hasValue(existing[field])
        ? existing[field]
        : (backup[field] ?? "");
    }

    // Combine lists without duplicating entries.
    merged.subject = mergeArrays(
      Array.isArray(existing.subject) ? existing.subject : [],
      Array.isArray(backup.subject) ? backup.subject : [],
    );

    merged.further_questions = mergeArrays(
      Array.isArray(existing.further_questions)
        ? existing.further_questions
        : [],
      Array.isArray(backup.further_questions) ? backup.further_questions : [],
    );

    // Preserve a meaningful existing status.
    if (
      !hasValue(existing.status) ||
      (existing.status === "to-examine" &&
        backup.status &&
        backup.status !== "to-examine")
    ) {
      merged.status = backup.status || existing.status || "to-examine";
    }

    // Avoid inflating visit counts when importing overlapping backups.
    merged.visit_count = Math.max(
      Number(existing.visit_count) || 0,
      Number(backup.visit_count) || 0,
    );

    merged.first_seen_at = earliestDate(
      existing.first_seen_at,
      backup.first_seen_at,
    );

    merged.last_seen_at = latestDate(
      existing.last_seen_at,
      backup.last_seen_at,
    );

    merged.archived_at = existing.archived_at || backup.archived_at || null;

    return merged;
  }

  function importVideos(incomingVideos) {
    return openDatabase().then((database) => {
      return new Promise((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, "readwrite");

        const store = transaction.objectStore(STORE_NAME);
        const request = store.getAll();

        let result = {
          added: 0,
          merged: 0,
        };

        request.onsuccess = () => {
          try {
            const existingVideos = new Map(
              request.result.map((video) => [video.id, video]),
            );

            for (const backupVideo of incomingVideos) {
              const existing = existingVideos.get(backupVideo.id);

              if (existing) {
                existingVideos.set(
                  backupVideo.id,
                  mergeVideo(existing, backupVideo),
                );

                result.merged++;
              } else {
                existingVideos.set(backupVideo.id, backupVideo);
                result.added++;
              }
            }

            for (const video of existingVideos.values()) {
              store.put(video);
            }
          } catch (error) {
            transaction.abort();
          }
        };

        transaction.oncomplete = () => resolve(result);

        transaction.onerror = () => reject(transaction.error);

        transaction.onabort = () =>
          reject(transaction.error || new Error("Import transaction aborted"));
      });
    });
  }

  function saveChannel(channel) {
    return runTransaction("channels", "readwrite", (store) =>
      store.put(channel),
    );
  }

  function getChannel(id) {
    return runTransaction("channels", "readonly", (store) => store.get(id));
  }

  function getAllChannels() {
    return runTransaction("channels", "readonly", (store) => store.getAll());
  }

  function deleteChannel(id) {
    return runTransaction("channels", "readwrite", (store) => store.delete(id));
  }

  function recordConsentRejection() {
    return openDatabase().then((database) => {
      return new Promise((resolve, reject) => {
        const transaction = database.transaction("privacy_stats", "readwrite");

        const store = transaction.objectStore("privacy_stats");
        const request = store.get("consent_rejections");

        let updatedRecord;

        request.onsuccess = () => {
          const current = request.result || {
            id: "consent_rejections",
            count: 0,
          };

          updatedRecord = {
            id: "consent_rejections",
            count: (Number(current.count) || 0) + 1,
            updated_at: new Date().toISOString(),
          };

          store.put(updatedRecord);
        };

        transaction.oncomplete = () => resolve(updatedRecord);

        transaction.onerror = () =>
          reject(transaction.error || new Error("Statistics update failed"));

        transaction.onabort = () =>
          reject(transaction.error || new Error("Statistics update aborted"));
      });
    });
  }

  function getPrivacyStatistics() {
    return runTransaction("privacy_stats", "readonly", (store) =>
      store.get("consent_rejections"),
    ).then((record) => ({
      consentRejections: Number(record?.count) || 0,
    }));
  }

  globalThis.MnemosyneStorage = {
    openDatabase,
    saveVideo,
    getVideo,
    getAllVideos,
    deleteVideo,
    importVideos,
    saveChannel,
    getChannel,
    getAllChannels,
    deleteChannel,
    recordConsentRejection,
    getPrivacyStatistics,
    addToWatchLater,
    removeFromWatchLater,
  };
})();

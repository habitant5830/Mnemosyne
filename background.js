async function migrateLegacyArchive() {
  const data = await browser.storage.local.get([
    "mnemosyne_archive",
    "mnemosyne_migration_v1",
  ]);

  if (data.mnemosyne_migration_v1) return;

  const archive = data.mnemosyne_archive;

  if (archive?.videos?.length) {
    for (const video of archive.videos) {
      await MnemosyneStorage.saveVideo(video);
    }
  }

  await browser.storage.local.set({
    mnemosyne_migration_v1: true,
  });

  console.info("[Mnemosyne] Legacy archive migrated.");
}

// Handle requests from other extension scripts.
browser.runtime.onMessage.addListener(async (message) => {
  try {
    await migrateLegacyArchive();

    switch (message.type) {
      case "SAVE_VIDEO":
        await MnemosyneStorage.saveVideo(message.video);
        return { success: true };

      case "GET_VIDEOS":
        return {
          success: true,
          videos: await MnemosyneStorage.getAllVideos(),
        };

      case "EXPORT_BACKUP": {
        const videos = await MnemosyneStorage.getAllVideos();

        return {
          success: true,
          backup: {
            app: "Mnemosyne",
            formatVersion: 1,
            exportedAt: new Date().toISOString(),
            videos,
          },
        };
      }

      case "IMPORT_BACKUP": {
        const backup = message.backup;

        if (
          !backup ||
          backup.app !== "Mnemosyne" ||
          backup.formatVersion !== 1 ||
          !Array.isArray(backup.videos)
        ) {
          return {
            success: false,
            error: "Invalid or unsupported Mnemosyne backup.",
          };
        }

        const validVideos = backup.videos.every(
          (video) =>
            video &&
            typeof video === "object" &&
            !Array.isArray(video) &&
            typeof video.id === "string" &&
            video.id.trim().length > 0,
        );

        if (!validVideos) {
          return {
            success: false,
            error: "The backup contains invalid video records.",
          };
        }

        const result = await MnemosyneStorage.importVideos(backup.videos);

        return {
          success: true,
          ...result,
        };
      }

      case "GET_VIDEO":
        return {
          success: true,
          video: await MnemosyneStorage.getVideo(message.id),
        };

      case "DELETE_VIDEO":
        await MnemosyneStorage.deleteVideo(message.id);
        return { success: true };

      case "GET_DIAGNOSTICS": {
        const database = await MnemosyneStorage.openDatabase();
        const videos = await MnemosyneStorage.getAllVideos();

        return {
          success: true,
          version: database.version,
          stores: [...database.objectStoreNames],
          count: videos.length,
          latest:
            videos.sort(
              (a, b) => new Date(b.last_seen_at) - new Date(a.last_seen_at),
            )[0] || null,
        };
      }

      case "GET_DASHBOARD": {
        const videos = await MnemosyneStorage.getAllVideos();

        // Find all open YouTube tabs.
        const tabs = await browser.tabs.query({
          url: "https://www.youtube.com/*",
        });

        // Find the active tab in the current browser window.
        const activeTabs = await browser.tabs.query({
          active: true,
          currentWindow: true,
        });

        const activeTabId = activeTabs[0]?.id;

        // Ask every YouTube tab for its actual playback state.
        const results = await Promise.all(
          tabs.map(async (tab) => {
            try {
              const state = await browser.tabs.sendMessage(tab.id, {
                type: "GET_PLAYBACK_STATE",
              });

              if (!state?.playing || !state.video) return null;

              return {
                video: state.video,
                lastPlayedAt: state.lastPlayedAt || 0,
                isActive: tab.id === activeTabId,
              };
            } catch {
              // Ignore tabs without a responding content script.
              return null;
            }
          }),
        );

        const playingVideos = results
          .filter(Boolean)
          .sort((a, b) => {
            // Prioritize the active browser tab, but only if it is playing.
            if (a.isActive !== b.isActive) {
              return a.isActive ? -1 : 1;
            }

            return b.lastPlayedAt - a.lastPlayedAt;
          })
          .map((item) => item.video);

        const totalVisits = videos.reduce(
          (sum, video) => sum + Math.max(1, Number(video.visit_count) || 1),
          0,
        );

        const repeatVisits = videos.reduce(
          (sum, video) =>
            sum + Math.max(0, (Number(video.visit_count) || 1) - 1),
          0,
        );

        const annotatedVideos = videos.filter(
          (video) =>
            (video.notes || "").trim() ||
            (video.main_argument || "").trim() ||
            (video.critical_response || "").trim() ||
            (video.subject || []).length ||
            (video.further_questions || []).length,
        ).length;

        return {
          success: true,
          playingVideos,
          stats: {
            uniqueVideos: videos.length,
            totalVisits,
            repeatVisits,
            annotatedVideos,
          },
        };
      }

      default:
        return { success: false, error: "Unknown request" };
    }
  } catch (error) {
    console.error("[Mnemosyne] Database error:", error);

    return {
      success: false,
      error: error.message,
    };
  }
});

console.info("[Mnemosyne] Background initialized.");

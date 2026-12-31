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

async function resolveChannel(input) {
  const value = input.trim();

  if (!value) {
    throw new Error("Enter a channel ID, handle, or URL.");
  }

  // A channel ID can be used directly.
  if (/^UC[\w-]{22}$/.test(value)) {
    return {
      id: value,
      name: value,
      url: `https://www.youtube.com/channel/${value}`,
    };
  }

  let url;

  try {
    url = new URL(
      value.startsWith("@") ? `https://www.youtube.com/${value}` : value,
    );
  } catch {
    throw new Error("Enter a valid YouTube channel URL or handle.");
  }

  if (
    !["www.youtube.com", "youtube.com", "m.youtube.com"].includes(url.hostname)
  ) {
    throw new Error("Only YouTube channel URLs are supported.");
  }

  const channelId = url.pathname.match(/^\/channel\/(UC[\w-]{22})\/?$/)?.[1];

  if (channelId) {
    return {
      id: channelId,
      name: channelId,
      url: `https://www.youtube.com/channel/${channelId}`,
    };
  }

  if (!url.pathname.startsWith("/@")) {
    throw new Error("Use a channel ID, channel URL, or @handle.");
  }

  const response = await fetch(url.href);

  if (!response.ok) {
    throw new Error("Could not retrieve that YouTube channel.");
  }

  const html = await response.text();

  const id =
    html.match(/<meta itemprop="channelId" content="(UC[\w-]+)"/)?.[1] ||
    html.match(/"externalId":"(UC[\w-]+)"/)?.[1];

  if (!id) {
    throw new Error("Could not resolve the channel ID for that handle.");
  }

  return {
    id,
    name: url.pathname.slice(1),
    url: `https://www.youtube.com/channel/${id}`,
  };
}

async function fetchSubscriptionFeed(channels) {
  const cutoff = Date.now() - 5 * 24 * 60 * 60 * 1000;

  const results = await Promise.allSettled(
    channels.map(async (channel) => {
      const url = new URL("https://www.youtube.com/feeds/videos.xml");
      url.searchParams.set("channel_id", channel.id);

      const response = await fetch(url);

      if (!response.ok) {
        throw new Error(`Feed unavailable for ${channel.name} (${channel.id})`);
      }

      const xml = new DOMParser().parseFromString(
        await response.text(),
        "application/xml",
      );

      if (xml.querySelector("parsererror")) {
        throw new Error("Invalid RSS feed.");
      }

      return [...xml.getElementsByTagName("entry")]
        .map((entry) => {
          const videoId = entry.getElementsByTagNameNS(
            "http://www.youtube.com/xml/schemas/2015",
            "videoId",
          )[0]?.textContent;

          const title = entry.getElementsByTagName("title")[0]?.textContent;
          const publishedAt =
            entry.getElementsByTagName("published")[0]?.textContent;

          if (!videoId || !title || !publishedAt) return null;

          const publishedTime = new Date(publishedAt).getTime();

          if (
            !Number.isFinite(publishedTime) ||
            publishedTime < cutoff ||
            publishedTime > Date.now()
          ) {
            return null;
          }

          return {
            id: videoId,
            title,
            url: `https://www.youtube.com/watch?v=${videoId}`,
            channel: {
              id: channel.id,
              name: channel.name,
              url: channel.url,
            },
            thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            published_at: publishedAt,
          };
        })
        .filter(Boolean);
    }),
  );

  const rejectedResults = results.filter(
    (result) => result.status === "rejected",
  );

  const videos = results
    .filter((result) => result.status === "fulfilled")
    .flatMap((result) => result.value);

  const uniqueVideos = [
    ...new Map(videos.map((video) => [video.id, video])).values(),
  ];

  const errors = rejectedResults.map((result) => result.reason.message);

  return {
    videos: uniqueVideos.sort(
      (a, b) => new Date(b.published_at) - new Date(a.published_at),
    ),
    errors,
  };
}

// Handle requests from other extension scripts.
browser.runtime.onMessage.addListener(async (message, sender) => {
  // Redirect the requesting YouTube tab to Mnemosyne.
  if (message.type === "REDIRECT_TO_HOMEPAGE") {
    if (sender.tab?.id === undefined) {
      return { success: false, error: "Requesting tab not found." };
    }

    await browser.tabs.update(sender.tab.id, {
      url: browser.runtime.getURL("subscriptions/homepage.html"),
    });

    return { success: true };
  }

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

      case "SAVE_CHANNEL":
        await MnemosyneStorage.saveChannel(message.channel);
        return { success: true };

      case "GET_CHANNELS":
        return {
          success: true,
          channels: await MnemosyneStorage.getAllChannels(),
        };

      case "DELETE_CHANNEL":
        await MnemosyneStorage.deleteChannel(message.id);
        return { success: true };

      case "EXPORT_CHANNELS":
        return {
          success: true,
          channels: await MnemosyneStorage.getAllChannels(),
        };

      case "IMPORT_CHANNELS": {
        const importedChannels = message.channels;

        if (!Array.isArray(importedChannels)) {
          return {
            success: false,
            error: "Invalid subscription backup format.",
          };
        }

        let imported = 0;
        let invalid = 0;
        let duplicateChannels = 0;

        for (const channel of importedChannels) {
          if (
            !channel ||
            typeof channel.id !== "string" ||
            !/^UC[\w-]{22}$/.test(channel.id)
          ) {
            invalid = invalid + 1;
            continue;
          }

          const existing = await MnemosyneStorage.getChannel(channel.id);

          if (existing) {
            duplicateChannels = duplicateChannels + 1;
            continue;
          }

          await MnemosyneStorage.saveChannel({
            id: channel.id,
            name: String(channel.name || "Unknown channel"),
            url: `https://www.youtube.com/channel/${channel.id}`,
            subscribed_at: channel.subscribed_at || new Date().toISOString(),
          });

          imported++;
        }

        return {
          success: true,
          imported,
          invalid,
          duplicateChannels,
        };
      }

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
          currentPlayingVideo: playingVideos[0]
            ? {
                ...playingVideos[0],
                channel: {
                  ...playingVideos[0].channel,
                  ...(await resolveChannel(playingVideos[0].channel.url).catch(
                    () => ({}),
                  )),
                },
              }
            : null,
          stats: {
            uniqueVideos: videos.length,
            totalVisits,
            repeatVisits,
            annotatedVideos,
          },
        };
      }

      case "GET_WATCH_HISTORY": {
        const videos = await MnemosyneStorage.getAllVideos();

        const history = videos.sort(
          (a, b) => new Date(b.last_seen_at) - new Date(a.last_seen_at),
        );

        return {
          success: true,
          videos: history,
        };
      }

      case "GET_WATCH_LATER": {
        const videos = await MnemosyneStorage.getAllVideos();

        const watchLater = videos
          .filter((video) => video.watch_later === true)
          .sort((a, b) => new Date(b.last_seen_at) - new Date(a.last_seen_at));

        return {
          success: true,
          videos: watchLater,
        };
      }

      case "ADD_TO_WATCH_LATER": {
        const success = await MnemosyneStorage.addToWatchLater(message.id);

        return { success: Boolean(success) };
      }

      case "REMOVE_FROM_WATCH_LATER": {
        const success = await MnemosyneStorage.removeFromWatchLater(message.id);

        return { success: Boolean(success) };
      }

      case "RESOLVE_CHANNEL":
        return {
          success: true,
          channel: await resolveChannel(message.input),
        };

      case "GET_SUBSCRIPTION_FEED": {
        const channels = await MnemosyneStorage.getAllChannels();
        const feed = await fetchSubscriptionFeed(channels);

        return {
          success: true,
          videos: feed.videos,
          errors: feed.errors,
        };
      }

      case "RECORD_CONSENT_REJECTION":
        await MnemosyneStorage.recordConsentRejection();

        return {
          success: true,
        };

      case "GET_PRIVACY_STATISTICS":
        return {
          success: true,
          statistics: await MnemosyneStorage.getPrivacyStatistics(),
        };

      case "RECORD_CONSENT_REJECTION":
        await MnemosyneStorage.recordConsentRejection();

        return {
          success: true,
        };

      case "GET_PRIVACY_STATISTICS":
        return {
          success: true,
          statistics: await MnemosyneStorage.getPrivacyStatistics(),
        };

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

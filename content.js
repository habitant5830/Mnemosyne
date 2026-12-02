let navigationToken = 0;
let lastSavedVideoId = null;

function getCurrentVideoId() {
  const url = new URL(window.location.href);

  if (url.pathname !== "/watch") return null;

  return url.searchParams.get("v");
}

function getPageTitle() {
  return (
    document
      .querySelector("ytd-watch-metadata h1 yt-formatted-string")
      ?.textContent?.trim() ||
    document.querySelector("ytd-watch-metadata h1")?.textContent?.trim() ||
    ""
  );
}

function getChannelData() {
  const selectors = [
    "#owner #channel-name a",
    "#owner ytd-channel-name a",
    "ytd-watch-metadata #owner a[href*='/@']",
    "ytd-watch-metadata #owner a[href*='/channel/']",
    "ytd-video-owner-renderer a[href*='/channel/']",
    "ytd-video-owner-renderer a[href*='/@']",
  ];

  let channelLink = null;

  for (const selector of selectors) {
    channelLink = document.querySelector(selector);

    if (channelLink) break;
  }

  if (!channelLink) {
    return {
      name: "",
      id: "",
      url: "",
    };
  }

  const channelUrl = new URL(channelLink.getAttribute("href"), location.origin);

  const channelName =
    channelLink.innerText?.trim() || channelLink.textContent?.trim() || "";

  const channelId = channelUrl.pathname.match(/\/channel\/([^/]+)/)?.[1] || "";

  return {
    name: channelName,
    id: channelId,
    url: channelUrl.href,
  };
}

function extractVideoData(videoId) {
  const title = getPageTitle();

  if (!title) return null;

  const channel = getChannelData();

  const thumbnail = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  const publishedAt =
    document.querySelector('meta[itemprop="datePublished"]')?.content || null;

  return {
    id: videoId,
    title,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    channel,
    thumbnail,
    published_at: publishedAt,
  };
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Wait for YouTube's video metadata to settle after navigation.
async function waitForVideoData(token, videoId) {
  let previousTitle = "";
  let stableCount = 0;

  for (let attempt = 0; attempt < 20; attempt++) {
    if (token !== navigationToken) return null;

    if (getCurrentVideoId() !== videoId) return null;

    const title = getPageTitle();

    if (title && title === previousTitle) {
      stableCount++;
    } else {
      stableCount = 0;
    }

    previousTitle = title;

    if (stableCount >= 2) {
      return extractVideoData(videoId);
    }

    await wait(400);
  }

  console.warn("[Mnemosyne] Video metadata did not stabilize:", videoId);
  return null;
}

// Save the extracted video to IndexedDB.
async function saveVideo(video) {
  try {
    const response = await browser.runtime.sendMessage({
      type: "GET_VIDEO",
      id: video.id,
    });

    if (!response?.success) {
      throw new Error(response?.error || "Database lookup failed");
    }

    const existing = response.video;
    const now = new Date().toISOString();

    const record = existing
      ? {
          ...existing,
          ...video,

          // Preserve previously saved channel data if extraction is empty.
          channel: video.channel.name ? video.channel : existing.channel,

          thumbnail: video.thumbnail || existing.thumbnail,

          archived_at: existing.archived_at || now,
          first_seen_at: existing.first_seen_at || now,
          last_seen_at: now,
          visit_count: (existing.visit_count || 0) + 1,
        }
      : {
          ...video,

          archived_at: now,
          first_seen_at: now,
          last_seen_at: now,
          visit_count: 1,

          subject: [],
          main_argument: "",
          critical_response: "",
          further_questions: [],
          status: "to-examine",
          notes: "",
        };

    const result = await browser.runtime.sendMessage({
      type: "SAVE_VIDEO",
      video: record,
    });

    if (!result?.success) {
      throw new Error(result?.error || "Database save failed");
    }

    console.info("[Mnemosyne] Saved:", video.id, video.title);
  } catch (error) {
    console.error("[Mnemosyne] Could not save video:", error);
  }
}

async function publishCurrentPage(video) {
  await browser.storage.local.set({
    mnemosyne_current_page: video
      ? {
          id: video.id,
          title: video.title,
          channel: video.channel,
          thumbnail: video.thumbnail,
          url: video.url,
          detected_at: new Date().toISOString(),
        }
      : null,
  });
}

async function handleNavigation() {
  const token = ++navigationToken;
  const videoId = getCurrentVideoId();

  if (!videoId) {
    await publishCurrentPage(null);
    return;
  }

  // Prevent duplicate saves from multiple events for the same navigation.
  if (videoId === lastSavedVideoId) return;

  const video = await waitForVideoData(token, videoId);

  if (!video || token !== navigationToken) return;

  await publishCurrentPage(video);

  await saveVideo(video);

  if (token === navigationToken) {
    lastSavedVideoId = videoId;
  }
}

// Initial page load.
handleNavigation();

// Subsequent YouTube SPA navigation.
window.addEventListener("yt-navigate-finish", handleNavigation);

// Track when playback starts in this tab.
let mnemosyneLastPlayStartedAt = 0;

document.addEventListener(
  "play",
  (event) => {
    if (event.target instanceof HTMLVideoElement) {
      mnemosyneLastPlayStartedAt = Date.now();
    }
  },
  true,
);

// Respond to playback-state requests from background.js.
browser.runtime.onMessage.addListener(async (message) => {
  if (message.type !== "GET_PLAYBACK_STATE") return;

  const videoElement =
    document.querySelector("video.html5-main-video") ||
    document.querySelector("video");

  const videoId = getCurrentVideoId();

  const playing = Boolean(
    videoElement &&
    videoId &&
    !videoElement.paused &&
    !videoElement.ended &&
    videoElement.readyState > 0,
  );

  if (!playing) {
    return { playing: false };
  }

  if (!mnemosyneLastPlayStartedAt) {
    mnemosyneLastPlayStartedAt = Date.now();
  }

  // Playback detection must not depend on YouTube's title selector.
  const video = extractVideoData(videoId) || {
    id: videoId,
    title:
      document.title.replace(/\s*-\s*YouTube$/, "").trim() ||
      "Untitled YouTube video",
    url: `https://www.youtube.com/watch?v=${videoId}`,
    channel: getChannelData(),
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };

  return {
    playing: true,
    lastPlayedAt: mnemosyneLastPlayStartedAt,
    video,
  };
});

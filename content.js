let navigationToken = 0;
let lastSavedVideoId = null;

// Wait to get YouTube's video metadata.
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

// Save extracted video to DB.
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
          channel: {
            ...existing.channel,
            ...video.channel,
            id: video.channel.id || existing.channel?.id || "",
            name: video.channel.name || existing.channel?.name || "",
            url: video.channel.url || existing.channel?.url || "",
          },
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
    return true;
  } catch (error) {
    console.error("[Mnemosyne] Could not save video:", error);
    return false;
  }
}

// Track when playback starts in this tab.
let mnemosyneLastPlayStartedAt = 0;

// Fetch page title
function getPageTitle() {
  return (
    document
      .querySelector("ytd-watch-metadata h1 yt-formatted-string")
      ?.textContent?.trim() ||
    document.querySelector("ytd-watch-metadata h1")?.textContent?.trim() ||
    ""
  );
}

// fetch channel informations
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
    channelLink.innerText?.trim() ||
    channelLink.textContent?.trim() ||
    channelLink.querySelector("img")?.alt?.trim() ||
    "";

  const channelId =
    channelUrl.pathname.match(/\/channel\/(UC[\w-]{22})/)?.[1] ||
    document.querySelector('meta[itemprop="channelId"]')?.content ||
    document
      .querySelector('meta[property="og:url"]')
      ?.content.match(/\/channel\/(UC[\w-]{22})/)?.[1] ||
    document
      .querySelector('link[itemprop="url"]')
      ?.href.match(/\/channel\/(UC[\w-]{22})/)?.[1] ||
    "";

  return {
    name: channelName,
    id: channelId,
    url: channelUrl.href,
  };
}

// Fetching the data about extracted video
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

// Add or update the Watch Later button on YouTube.
async function updateWatchLaterButton(video) {
  const container = document.querySelector("#top-level-buttons-computed");
  if (!container) return;

  let button = document.getElementById("mnemosyne-watch-later");

  if (!button) {
    button = document.createElement("button");
    button.id = "mnemosyne-watch-later";
    button.type = "button";

    button.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      const videoId = button.dataset.videoId;
      const isSaved = button.dataset.saved === "true";

      button.disabled = true;

      try {
        const response = await browser.runtime.sendMessage({
          type: isSaved ? "REMOVE_FROM_WATCH_LATER" : "ADD_TO_WATCH_LATER",
          id: videoId,
        });

        if (!response?.success) {
          throw new Error("Watch Later update failed.");
        }

        button.dataset.saved = String(!isSaved);
        button.textContent = isSaved ? "Save for later" : "Remove from later";
      } catch (error) {
        console.error("[Mnemosyne] Watch Later error:", error);
      } finally {
        button.disabled = false;
      }
    });

    container.appendChild(button);
  } else if (button.parentElement !== container) {
    container.appendChild(button);
  }

  button.dataset.videoId = video.id;
  button.disabled = false;

  const response = await browser.runtime.sendMessage({
    type: "GET_VIDEO",
    id: video.id,
  });

  const isSaved = response?.success && response.video?.watch_later === true;

  button.dataset.saved = String(isSaved);
  button.textContent = isSaved ? "Remove from later" : "Save for later";
}

// Wait for the specified duration.
function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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

// Automatically reject optional YouTube cookie consent.
(() => {
  const DIALOG_SELECTOR = "ytd-consent-bump-v2-lightbox";

  const REJECT_SELECTOR =
    'button[aria-label="Reject the use of cookies and other data for the purposes described"]';

  const processedDialogs = new WeakSet();

  async function waitForDialogDismissal(dialog, timeout = 8000) {
    function isDialogHidden() {
      if (!dialog.isConnected) {
        return true;
      }

      if (dialog.hidden || dialog.getAttribute("aria-hidden") === "true") {
        return true;
      }

      const style = window.getComputedStyle(dialog);

      return (
        style.display === "none" ||
        style.visibility === "hidden" ||
        style.opacity === "0" ||
        dialog.getBoundingClientRect().width === 0 ||
        dialog.getBoundingClientRect().height === 0
      );
    }

    if (isDialogHidden()) {
      return true;
    }

    return new Promise((resolve) => {
      const observer = new MutationObserver(() => {
        if (isDialogHidden()) {
          observer.disconnect();
          clearTimeout(timer);
          resolve(true);
        }
      });

      const timer = setTimeout(() => {
        observer.disconnect();
        resolve(isDialogHidden());
      }, timeout);

      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["hidden", "style", "class", "aria-hidden"],
      });
    });
  }

  async function handleConsentDialog(dialog) {
    if (processedDialogs.has(dialog)) return;

    const rejectButton = dialog.querySelector(REJECT_SELECTOR);

    if (!rejectButton) return;

    if (
      rejectButton.disabled ||
      rejectButton.getAttribute("aria-disabled") === "true"
    ) {
      return;
    }

    processedDialogs.add(dialog);

    console.info("[Mnemosyne] Rejecting optional consent.");

    rejectButton.click();

    const dismissed = await waitForDialogDismissal(dialog);

    if (!dismissed) {
      console.warn(
        "[Mnemosyne] Consent dialog did not disappear. No statistic recorded.",
      );
      return;
    }

    try {
      const response = await browser.runtime.sendMessage({
        type: "RECORD_CONSENT_REJECTION",
      });

      if (!response?.success) {
        throw new Error(response?.error || "Statistics update failed.");
      }

      console.info("[Mnemosyne] Consent rejection recorded.");
    } catch (error) {
      console.error("[Mnemosyne] Could not record consent rejection:", error);
    }
  }

  function scanForConsentDialog() {
    const dialog = document.querySelector(DIALOG_SELECTOR);

    if (dialog) {
      handleConsentDialog(dialog);
    }
  }

  const observer = new MutationObserver(scanForConsentDialog);

  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  scanForConsentDialog();
})();

// Handling navigation
async function handleNavigation() {
  const token = ++navigationToken;
  const videoId = getCurrentVideoId();

  // Prevent duplicate saves from multiple events for the same navigation.
  if (!videoId || videoId === lastSavedVideoId) return;

  const video = await waitForVideoData(token, videoId);

  if (!video || token !== navigationToken) return;

  const saved = await saveVideo(video);
  await updateWatchLaterButton(video);

  if (saved && token === navigationToken) {
    lastSavedVideoId = videoId;
  }
}

// Current video id
function getCurrentVideoId() {
  const url = new URL(window.location.href);

  if (url.pathname !== "/watch") return null;

  return url.searchParams.get("v");
}

// Redirect unwanted YouTube pages to Mnemosyne.
function redirectUnwantedPages() {
  const url = new URL(window.location.href);

  if (url.pathname === "/" || url.pathname === "/shorts") {
    browser.runtime.sendMessage({
      type: "REDIRECT_TO_HOMEPAGE",
    });
  }
}

// Function calls
handleNavigation();
redirectUnwantedPages();

// Event listeners
window.addEventListener("yt-navigate-finish", handleNavigation);
window.addEventListener("yt-navigate-finish", redirectUnwantedPages);

document.addEventListener(
  "play",
  (event) => {
    if (event.target instanceof HTMLVideoElement) {
      mnemosyneLastPlayStartedAt = Date.now();
    }
  },
  true,
);

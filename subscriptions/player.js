(() => {
  const videoId = new URLSearchParams(window.location.search).get("videoId");

  const playerContainer = document.getElementById("player-container");
  const titleElement = document.getElementById("video-title");
  const channelElement = document.getElementById("video-channel");
  const dateElement = document.getElementById("video-date");
  const watchLaterButton = document.getElementById("watch-later-button");

  async function loadVideo() {
    if (!videoId) {
      playerContainer.textContent = "No video ID provided.";
      return;
    }

    try {
      const response = await browser.runtime.sendMessage({
        type: "GET_VIDEO",
        id: videoId,
      });

      if (!response?.success || !response.video) {
        throw new Error("Video not found in Mnemosyne.");
      }

      const video = response.video;

      titleElement.textContent = video.title;
      channelElement.textContent = video.channel?.name || "Unknown channel";

      dateElement.textContent = video.published_at
        ? new Date(video.published_at).toLocaleDateString("en-IN")
        : "";

      const iframe = document.createElement("iframe");
      iframe.src = `https://habitant5830.github.io/Mnemosyne/player-host/?videoId=${encodeURIComponent(videoId)}`;
      iframe.title = video.title;
      iframe.allow =
        "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
      iframe.allowFullscreen = true;

      playerContainer.replaceChildren(iframe);

      watchLaterButton.hidden = false;
      updateWatchLaterButton(video);
    } catch (error) {
      playerContainer.textContent = error.message;
      console.error("[Mnemosyne] Player error:", error);
    }
  }

  function updateWatchLaterButton(video) {
    const isSaved = video.watch_later === true;

    watchLaterButton.dataset.saved = String(isSaved);
    watchLaterButton.textContent = isSaved
      ? "Remove from Watch Later"
      : "Save for later";
  }

  watchLaterButton.addEventListener("click", async () => {
    const isSaved = watchLaterButton.dataset.saved === "true";

    watchLaterButton.disabled = true;

    try {
      const response = await browser.runtime.sendMessage({
        type: isSaved ? "REMOVE_FROM_WATCH_LATER" : "ADD_TO_WATCH_LATER",
        id: videoId,
      });

      if (!response?.success) {
        throw new Error("Could not update Watch Later.");
      }

      watchLaterButton.dataset.saved = String(!isSaved);
      watchLaterButton.textContent = isSaved
        ? "Save for later"
        : "Remove from Watch Later";
    } catch (error) {
      console.error("[Mnemosyne] Watch Later error:", error);
    } finally {
      watchLaterButton.disabled = false;
    }
  });

  document.getElementById("back-button").addEventListener("click", () => {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      window.location.href = browser.runtime.getURL(
        "subscriptions/homepage.html",
      );
    }
  });

  loadVideo();
})();

(() => {
  const params = new URLSearchParams(window.location.search);
  const channelUrl = params.get("channelUrl");

  const channelName = document.getElementById("channel-name");
  const channelLink = document.getElementById("channel-link");
  const archivedVideos = document.getElementById("archived-videos");
  const recentVideos = document.getElementById("recent-videos");

  function normalizeUrl(url) {
    if (!url) return "";

    try {
      const parsed = new URL(url);
      return `${parsed.origin}${parsed.pathname}`.replace(/\/$/, "");
    } catch {
      return "";
    }
  }

  function renderVideos(container, videos) {
    container.replaceChildren();

    if (videos.length === 0) {
      container.textContent = "No videos found.";
      return;
    }

    videos.forEach((video) => {
      const item = document.createElement("article");

      const thumbnail = document.createElement("img");
      thumbnail.src = video.thumbnail || "";
      thumbnail.alt = video.title || "Video thumbnail";

      const title = document.createElement("a");
      title.href = browser.runtime.getURL(
        `subscriptions/player.html?videoId=${encodeURIComponent(video.id)}`,
      );
      title.textContent = video.title || "Untitled video";

      item.append(thumbnail, title);
      container.appendChild(item);
    });
  }

  async function loadChannel() {
    if (!channelUrl) {
      channelName.textContent = "No channel URL provided.";
      return;
    }

    try {
      const [channelsResponse, videosResponse, feedResponse] =
        await Promise.all([
          browser.runtime.sendMessage({ type: "GET_CHANNELS" }),
          browser.runtime.sendMessage({ type: "GET_VIDEOS" }),
          browser.runtime.sendMessage({ type: "GET_SUBSCRIPTION_FEED" }),
        ]);

      const channels = channelsResponse.channels || [];
      const videos = videosResponse.videos || [];
      const feedVideos = feedResponse.videos || [];

      const requestedUrl = normalizeUrl(channelUrl);

      const requestedHandle = new URL(channelUrl).pathname
        .match(/^\/@([^/]+)/)?.[1]
        ?.toLowerCase();
      console.log("Feed videos:", feedVideos);
      console.log("Saved channel:", channels);
      console.log("Requested handle:", requestedHandle);

      const savedChannel = channels.find((channel) => {
        const savedHandle = channel.name?.replace(/^@/, "").toLowerCase();

        return (
          normalizeUrl(channel.url) === requestedUrl ||
          (requestedHandle && savedHandle === requestedHandle)
        );
      });

      const archived = videos.filter(
        (video) =>
          normalizeUrl(video.channel?.url) === requestedUrl ||
          (savedChannel?.id && video.channel?.id === savedChannel.id),
      );

      const channel =
        savedChannel || archived.find((video) => video.channel)?.channel;

      channelName.textContent = channel?.name || "Unknown channel";
      channelLink.href = channel?.url || channelUrl;

      renderVideos(archivedVideos, archived);

      const recent = feedVideos.filter((video) => {
        const feedHandle = video.channel?.name?.replace(/^@/, "").toLowerCase();

        return (
          (savedChannel?.id && video.channel?.id === savedChannel.id) ||
          (requestedHandle && feedHandle === requestedHandle)
        );
      });

      renderVideos(recentVideos, recent);
    } catch (error) {
      console.error("Failed to load channel:", error);
      channelName.textContent = "Unable to load channel.";
    }
  }

  loadChannel();
})();

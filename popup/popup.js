const videoList = document.getElementById("video-list");
const searchInput = document.getElementById("search");
const archiveCount = document.getElementById("archive-count");
const themeToggle = document.getElementById("theme-toggle");
const colorSchemeToggle = document.getElementById("color-scheme-toggle");
const colorSchemePopover = document.getElementById("color-scheme-popover");
const colorSchemeOptions = document.getElementById("color-scheme-options");
const currentChannel = document.getElementById("current-channel");
const channelInput = document.getElementById("channel-input");
const addChannelButton = document.getElementById("add-channel");
const channelList = document.getElementById("channel-list");
const subscriptionFeed = document.getElementById("subscription-feed");
const exportSubscriptionsButton = document.getElementById(
  "export-subscriptions",
);
const importSubscriptionsButton = document.getElementById(
  "import-subscriptions",
);
const exportSubscriptionsCsvButton = document.getElementById(
  "export-subscriptions-csv",
);
const importSubscriptionsCsvButton = document.getElementById(
  "import-subscriptions-csv",
);

let videos = [];
let channels = [];
let currentPlayingVideo = null;

function getChannelName(channel) {
  return typeof channel === "string"
    ? channel
    : channel?.name || "Unknown channel";
}

async function loadSubscriptions() {
  currentChannel.replaceChildren();
  channelList.replaceChildren();

  try {
    const dashboard = await browser.runtime.sendMessage({
      type: "GET_DASHBOARD",
    });

    if (!dashboard?.success) {
      throw new Error(`Dashboard: ${dashboard?.error || "Request failed"}`);
    }

    currentPlayingVideo = dashboard.currentPlayingVideo;

    const response = await browser.runtime.sendMessage({
      type: "GET_CHANNELS",
    });

    if (!response?.success) {
      throw new Error(`Channels: ${response?.error || "Request failed"}`);
    }

    channels = response.channels || [];

    renderCurrentChannel(currentPlayingVideo);
    renderChannelList();

    await loadSubscriptionFeed();
  } catch (error) {
    showMessage(currentChannel, error.message);
  }
}

async function loadSubscriptionFeed() {
  subscriptionFeed.replaceChildren();

  showMessage(subscriptionFeed, "Loading recent uploads...");

  try {
    const response = await browser.runtime.sendMessage({
      type: "GET_SUBSCRIPTION_FEED",
    });

    if (!response?.success) {
      throw new Error(response?.error || "Could not load feed.");
    }

    subscriptionFeed.replaceChildren();

    if (!response.videos.length) {
      showMessage(
        subscriptionFeed,
        "No uploads found from your channels in the last 5 days.",
      );
      return;
    }

    response.videos.forEach((video) => {
      const item = document.createElement("div");
      item.className = "subscription-video";

      const thumbnail = document.createElement("img");
      thumbnail.src = video.thumbnail;
      thumbnail.alt = "";
      thumbnail.loading = "lazy";

      const details = document.createElement("div");

      const title = document.createElement("a");
      title.href = video.url;
      title.textContent = video.title;
      title.target = "_blank";
      title.rel = "noopener noreferrer";

      const channel = document.createElement("p");
      channel.textContent = video.channel.name;

      const date = document.createElement("small");
      date.textContent = new Date(video.published_at).toLocaleDateString();

      details.append(title, channel, date);
      item.append(thumbnail, details);
      subscriptionFeed.append(item);
    });
  } catch (error) {
    showMessage(subscriptionFeed, `Feed error: ${error.message}`);
  }
}

function renderCurrentChannel(video) {
  currentChannel.replaceChildren();

  const channel = video?.channel;

  if (!channel?.id) {
    showMessage(
      currentChannel,
      "No playing video with a valid channel ID detected.",
    );
    return;
  }

  const card = document.createElement("div");
  card.className = "current-card";

  if (video.id) {
    const thumbnail = document.createElement("img");
    thumbnail.className = "thumbnail";
    thumbnail.src =
      video.thumbnail ||
      `https://i.ytimg.com/vi/${encodeURIComponent(video.id)}/hqdefault.jpg`;
    thumbnail.alt = "";
    thumbnail.loading = "lazy";
    card.append(thumbnail);
  }

  const info = document.createElement("div");
  info.className = "current-info";

  const title = document.createElement("p");
  title.className = "current-title";
  title.textContent = video.title || "Untitled video";

  const channelName = document.createElement("p");
  channelName.className = "current-channel";
  channelName.textContent = getChannelName(channel);

  info.append(title, channelName);
  card.append(info);

  const isSubscribed = channels.some((item) => item.id === channel.id);

  const button = document.createElement("button");
  button.textContent = isSubscribed ? "Already subscribed" : "Subscribe";
  button.disabled = isSubscribed;

  button.addEventListener("click", async () => {
    button.disabled = true;
    button.textContent = "Subscribing...";

    try {
      const savedChannel = {
        id: channel.id,
        name: channel.name || "Unknown channel",
        url: channel.url || `https://www.youtube.com/channel/${channel.id}`,
        subscribed_at: new Date().toISOString(),
      };

      const result = await browser.runtime.sendMessage({
        type: "SAVE_CHANNEL",
        channel: savedChannel,
      });

      if (!result?.success) {
        throw new Error(result?.error || "Subscription failed.");
      }

      channels.push(savedChannel);

      renderCurrentChannel(video);
      renderChannelList();
      await loadSubscriptionFeed();
    } catch (error) {
      button.disabled = false;
      button.textContent = "Subscribe";
      showMessage(currentChannel, error.message);
    }
  });

  currentChannel.append(card, button);
}

function renderChannelList() {
  channelList.replaceChildren();

  if (!channels.length) {
    showMessage(channelList, "You haven't subscribed to any channels yet.");
    return;
  }

  channels.forEach((channel) => {
    const item = document.createElement("div");
    item.className = "channel-item";

    const name = document.createElement("span");
    name.textContent = channel.name || "Unknown channel";

    const removeButton = document.createElement("button");
    removeButton.textContent = "Remove";
    removeButton.title = "Remove subscription";

    removeButton.addEventListener("click", async () => {
      const result = await browser.runtime.sendMessage({
        type: "DELETE_CHANNEL",
        id: channel.id,
      });

      if (!result?.success) return;

      channels = channels.filter((item) => item.id !== channel.id);

      renderChannelList();
      renderCurrentChannel(currentPlayingVideo);
      await loadSubscriptionFeed();
    });

    item.append(name, removeButton);
    channelList.append(item);
  });
}

async function addManualChannel() {
  const input = channelInput.value.trim();

  if (!input) {
    showMessage(channelList, "Enter a channel ID, handle, or URL.");
    return;
  }

  addChannelButton.disabled = true;

  try {
    const resolved = await browser.runtime.sendMessage({
      type: "RESOLVE_CHANNEL",
      input,
    });

    if (!resolved?.success) {
      throw new Error(resolved?.error || "Could not resolve channel.");
    }

    const channel = resolved.channel;

    if (channels.some((item) => item.id === channel.id)) {
      throw new Error("You're already subscribed to this channel.");
    }

    const saved = await browser.runtime.sendMessage({
      type: "SAVE_CHANNEL",
      channel: {
        ...channel,
        subscribed_at: new Date().toISOString(),
      },
    });

    if (!saved?.success) {
      throw new Error(saved?.error || "Could not save subscription.");
    }

    channels.push({
      ...channel,
      subscribed_at: new Date().toISOString(),
    });

    channelInput.value = "";
    renderChannelList();
    await loadSubscriptionFeed();
  } catch (error) {
    showMessage(channelList, error.message);
  } finally {
    addChannelButton.disabled = false;
  }
}

addChannelButton.addEventListener("click", addManualChannel);

function openSubscriptionBackup() {
  browser.tabs.create({
    url: browser.runtime.getURL("subscriptions.html"),
  });
}

exportSubscriptionsButton.addEventListener("click", openSubscriptionBackup);

importSubscriptionsButton.addEventListener("click", openSubscriptionBackup);

exportSubscriptionsCsvButton.addEventListener("click", openSubscriptionBackup);

importSubscriptionsCsvButton.addEventListener("click", openSubscriptionBackup);

// Theme and colour schemes
const colorSchemes = [
  { name: "Ocean", id: "ocean", dark: "#55B6F0", light: "#1769AA" },
  { name: "Forest", id: "forest", dark: "#62C58A", light: "#237A48" },
  { name: "Violet", id: "violet", dark: "#B59AF5", light: "#7050B5" },
  { name: "Rose", id: "rose", dark: "#F08DB0", light: "#B83F70" },
  { name: "Amber", id: "amber", dark: "#F2B84B", light: "#956000" },
  { name: "Crimson", id: "crimson", dark: "#F08080", light: "#B83232" },
  { name: "Teal", id: "teal", dark: "#54C9C0", light: "#167D78" },
  { name: "Slate", id: "slate", dark: "#A6B6CC", light: "#52657D" },
];

function renderColorSchemes(theme, selectedScheme) {
  colorSchemeOptions.replaceChildren();

  colorSchemes.forEach((scheme) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "scheme-option";
    button.setAttribute("aria-pressed", String(scheme.id === selectedScheme));

    const preview = document.createElement("span");
    preview.className = "scheme-preview";
    preview.style.setProperty(
      "--preview-color",
      theme === "light" ? scheme.light : scheme.dark,
    );

    const label = document.createElement("span");
    label.textContent = scheme.name;

    button.append(preview, label);

    button.addEventListener("click", async () => {
      document.body.dataset.scheme = scheme.id;

      await browser.storage.local.set({
        mnemosyne_color_scheme: scheme.id,
      });

      renderColorSchemes(theme, scheme.id);
    });

    colorSchemeOptions.append(button);
  });
}

async function loadTheme() {
  const settings = await browser.storage.local.get([
    "mnemosyne_theme",
    "mnemosyne_color_scheme",
  ]);

  const theme = settings.mnemosyne_theme || "light";
  const scheme = settings.mnemosyne_color_scheme || "ocean";

  document.body.classList.toggle("light", theme === "light");
  document.body.dataset.scheme = scheme;

  themeToggle.textContent = theme === "light" ? "☾" : "☀";

  renderColorSchemes(theme, scheme);
}

themeToggle.addEventListener("click", async () => {
  const light = document.body.classList.toggle("light");
  const theme = light ? "light" : "dark";
  const scheme = document.body.dataset.scheme || "ocean";

  themeToggle.textContent = light ? "☾" : "☀";

  await browser.storage.local.set({
    mnemosyne_theme: theme,
  });

  renderColorSchemes(theme, scheme);
});

colorSchemeToggle.addEventListener("click", () => {
  const isHidden = colorSchemePopover.hidden;
  colorSchemePopover.hidden = !isHidden;
  colorSchemeToggle.setAttribute("aria-expanded", String(isHidden));
});

document.addEventListener("click", (event) => {
  if (
    !colorSchemePopover.contains(event.target) &&
    !colorSchemeToggle.contains(event.target)
  ) {
    colorSchemePopover.hidden = true;
    colorSchemeToggle.setAttribute("aria-expanded", "false");
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    colorSchemePopover.hidden = true;
    colorSchemeToggle.setAttribute("aria-expanded", "false");
  }
});

// Tabs
document.querySelectorAll(".tab").forEach((button) => {
  button.addEventListener("click", () => {
    const selected = button.dataset.tab;

    document.querySelectorAll(".tab").forEach((tab) => {
      tab.classList.toggle("active", tab === button);
    });

    document.getElementById("watched-panel").hidden = selected !== "watched";

    document.getElementById("overview-panel").hidden = selected !== "overview";

    if (selected === "overview") loadOverview();
    if (selected === "subscriptions") loadSubscriptions();

    document.getElementById("subscriptions-panel").hidden =
      selected !== "subscriptions";
  });
});

// Watched archive
async function loadArchive() {
  videoList.replaceChildren();

  const loading = document.createElement("p");
  loading.className = "message";
  loading.textContent = "Loading archive...";
  videoList.append(loading);

  try {
    const response = await browser.runtime.sendMessage({
      type: "GET_VIDEOS",
    });

    if (!response?.success) {
      throw new Error(response?.error || "Could not load archive");
    }

    videos = response.videos || [];

    videos.sort(
      (a, b) =>
        new Date(b.last_seen_at || b.archived_at || 0) -
        new Date(a.last_seen_at || a.archived_at || 0),
    );

    archiveCount.textContent = `${videos.length} ${videos.length === 1 ? "video" : "videos"}`;

    renderVideos();
  } catch (error) {
    showMessage(videoList, `Archive error: ${error.message}`);
  }
}

function renderVideos() {
  videoList.replaceChildren();

  const query = searchInput.value.trim().toLowerCase();

  const filtered = videos.filter((video) => {
    return (
      (video.title || "").toLowerCase().includes(query) ||
      getChannelName(video.channel).toLowerCase().includes(query)
    );
  });

  if (!filtered.length) {
    showMessage(
      videoList,
      videos.length ? "No matching videos found." : "Your archive is empty.",
    );
    return;
  }

  filtered.forEach((video) => {
    videoList.append(createVideoCard(video));
  });
}

function createVideoCard(video) {
  const card = document.createElement("article");
  card.className = "video-card";

  if (video.id) {
    const thumbnail = document.createElement("img");
    thumbnail.className = "thumbnail";
    thumbnail.src = `https://i.ytimg.com/vi/${encodeURIComponent(video.id)}/hqdefault.jpg`;
    thumbnail.alt = "";
    thumbnail.loading = "lazy";
    card.append(thumbnail);
  }

  const info = document.createElement("div");
  info.className = "video-info";

  const title = document.createElement("a");
  title.className = "video-title";
  title.textContent = video.title || "Untitled video";
  title.href = `https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}`;
  title.target = "_blank";
  title.rel = "noopener noreferrer";

  const channel = document.createElement("p");
  channel.className = "channel";
  channel.textContent = getChannelName(video.channel);

  const date = document.createElement("p");
  date.className = "video-date";

  const timestamp = video.last_seen_at || video.archived_at;

  date.textContent = timestamp
    ? `Last visited: ${new Date(timestamp).toLocaleString()}`
    : "Date unavailable";

  info.append(title, channel, date);
  card.append(info);

  return card;
}

// Overview
async function loadOverview() {
  const currentPage = document.getElementById("current-page");

  try {
    const response = await browser.runtime.sendMessage({
      type: "GET_DASHBOARD",
    });

    if (!response?.success) {
      throw new Error(response?.error || "Could not load dashboard");
    }

    const playingVideos = response.playingVideos || [];
    const stats = response.stats;

    renderPlayingVideos(playingVideos);

    document.getElementById("stat-videos").textContent = stats.uniqueVideos;

    document.getElementById("stat-visits").textContent = stats.totalVisits;

    document.getElementById("stat-repeats").textContent = stats.repeatVisits;

    document.getElementById("stat-annotated").textContent =
      stats.annotatedVideos;
  } catch (error) {
    showMessage(currentPage, `Dashboard error: ${error.message}`);
  }
}

function renderPlayingVideos(videos) {
  const container = document.getElementById("current-page");
  container.replaceChildren();

  if (!videos.length) {
    showMessage(container, "Nothing is currently playing.");
    return;
  }

  videos.forEach((video) => {
    const card = document.createElement("div");
    card.className = "current-card";

    if (video.id) {
      const thumbnail = document.createElement("img");
      thumbnail.className = "thumbnail";
      thumbnail.src = `https://i.ytimg.com/vi/${encodeURIComponent(video.id)}/hqdefault.jpg`;
      thumbnail.alt = "";
      thumbnail.loading = "lazy";
      card.append(thumbnail);
    }

    const info = document.createElement("div");
    info.className = "current-info";

    const title = document.createElement("p");
    title.className = "current-title";
    title.textContent = video.title || "Untitled video";

    const channel = document.createElement("p");
    channel.className = "current-channel";
    channel.textContent = getChannelName(video.channel);

    info.append(title, channel);
    card.append(info);
    container.append(card);
  });
}

function showMessage(container, message) {
  container.replaceChildren();

  const element = document.createElement("p");
  element.className = "message";
  element.textContent = message;

  container.append(element);
}

// Search and startup
searchInput.addEventListener("input", renderVideos);

loadTheme();
loadArchive();

// Data management
const exportButton = document.getElementById("export-backup");
const importButton = document.getElementById("import-backup");

function openDataManagement() {
  browser.tabs.create({
    url: browser.runtime.getURL("subscriptions.html"),
  });
}

exportButton.addEventListener("click", openDataManagement);
importButton.addEventListener("click", openDataManagement);

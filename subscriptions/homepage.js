const dashboardButtons = document.querySelectorAll(".dashboard-card");
const pages = document.querySelectorAll("main section");
const backButtons = document.querySelectorAll(".back-to-dashboard");

// Sync theme with popup
async function loadTheme() {
  const settings = await browser.storage.local.get([
    "mnemosyne_theme",
    "mnemosyne_color_scheme",
  ]);

  const theme = settings.mnemosyne_theme || "light";
  const scheme = settings.mnemosyne_color_scheme || "ocean";

  document.body.classList.toggle("light", theme === "light");
  document.body.dataset.scheme = scheme;
}

// Live theme switching
browser.storage.onChanged.addListener((changes, areaName) => {
  if (
    areaName === "local" &&
    (changes.mnemosyne_theme || changes.mnemosyne_color_scheme)
  ) {
    loadTheme();
  }
});

function hideAllPages() {
  pages.forEach((section) => {
    section.hidden = true;
  });
}

function showPage(pageId) {
  const page = document.getElementById(pageId);
  if (!page) {
    console.error(`Page not found: ${pageId}`);
    return;
  }
  window.location.hash = pageId;
  hideAllPages();
  page.hidden = false;
}

async function loadChannels() {
  const response = await browser.runtime.sendMessage({
    type: "GET_CHANNELS",
  });
  const channelList = document.getElementById("channel-list");
  response.channels.forEach((channel) => {
    // Channel name
    const channelElement = document.createElement("div");
    channelElement.classList.add("channel-item");
    channelElement.textContent = channel.name;

    // Channel url
    const channelUrl = document.createElement("a");
    channelUrl.textContent = channel.url;
    channelUrl.href = channel.url;

    // Subscribed date
    const subscribedDate = document.createElement("p");
    const date = new Date(channel.subscribed_at);
    subscribedDate.textContent = `Subscribed on ${date.toLocaleDateString("en-IN")}`;

    // Unsubscribed button
    const unsubscribeButton = document.createElement("button");
    unsubscribeButton.textContent = "Unsubscribe";

    unsubscribeButton.addEventListener("click", async () => {
      const response = await browser.runtime.sendMessage({
        type: "DELETE_CHANNEL",
        id: channel.id,
      });
      if (response.success) {
        channelElement.remove();
        console.log("Channel unsubscribed:", channel.name);
      }
    });

    // Append to parent
    channelElement.appendChild(channelUrl);
    channelElement.appendChild(subscribedDate);
    channelElement.appendChild(unsubscribeButton);
    channelList.appendChild(channelElement);
  });
}

async function loadFeed() {
  const feedList = document.getElementById("feed-list");
  feedList.textContent = "Loading feed...";

  try {
    const response = await browser.runtime.sendMessage({
      type: "GET_SUBSCRIPTION_FEED",
    });

    if (!response.success) {
      throw new Error("Failed to load subscription feed.");
    }

    renderFeed(response.videos, response.errors);
  } catch (error) {
    feedList.textContent = error.message;
  }
}

async function loadHistory() {
  const historyList = document.getElementById("history-list");
  historyList.textContent = "Loading history...";

  try {
    const response = await browser.runtime.sendMessage({
      type: "GET_WATCH_HISTORY",
    });

    if (!response.success) {
      throw new Error("Failed to load watch history.");
    }

    renderHistory(response.videos);
  } catch (error) {
    historyList.textContent = error.message;
  }
}

function createChannelLink(channel) {
  const element = document.createElement(channel?.url ? "a" : "span");

  element.textContent = channel?.name || "Unknown channel";

  if (channel?.url) {
    element.href = browser.runtime.getURL(
      `subscriptions/channel.html?channelUrl=${encodeURIComponent(channel.url)}`,
    );
  }

  return element;
}

function renderHistory(videos) {
  const historyList = document.getElementById("history-list");
  historyList.replaceChildren();

  if (videos.length === 0) {
    historyList.textContent = "No watched videos yet.";
    return;
  }

  videos.forEach((video) => {
    console.log("Video channel:", video.channel);
    const item = document.createElement("article");

    const thumbnail = document.createElement("img");
    thumbnail.src = video.thumbnail;
    thumbnail.alt = video.title;

    const title = document.createElement("a");
    title.href = browser.runtime.getURL(
      `subscriptions/player.html?videoId=${encodeURIComponent(video.id)}`,
    );
    title.textContent = video.title;

    const channel = document.createElement("p");
    channel.appendChild(createChannelLink(video.channel));

    const watched = document.createElement("p");
    watched.textContent = `Last watched: ${new Date(video.last_seen_at).toLocaleDateString("en-IN")}`;

    const visits = document.createElement("p");
    visits.textContent = `Visits: ${video.visit_count || 1}`;

    item.append(thumbnail, title, channel, watched, visits);
    historyList.appendChild(item);
  });
}

function renderFeed(videos, errors) {
  const feedList = document.getElementById("feed-list");
  feedList.replaceChildren();

  if (videos.length === 0) {
    feedList.textContent = "No recent videos found.";
  }

  videos.forEach((video) => {
    const item = document.createElement("article");

    const thumbnail = document.createElement("img");
    thumbnail.src = video.thumbnail;
    thumbnail.alt = video.title;

    const title = document.createElement("a");
    title.href = browser.runtime.getURL(
      `subscriptions/player.html?videoId=${encodeURIComponent(video.id)}`,
    );
    title.textContent = video.title;

    const channel = document.createElement("p");
    channel.textContent = video.channel.name;

    const published = document.createElement("p");
    published.textContent = new Date(video.published_at).toLocaleDateString(
      "en-IN",
    );

    item.append(thumbnail, title, channel, published);
    feedList.appendChild(item);
  });

  errors.forEach((error) => {
    const message = document.createElement("p");
    message.textContent = error;
    feedList.appendChild(message);
  });
}

async function loadWatchLater() {
  const list = document.getElementById("watch-later-list");
  list.textContent = "Loading Watch Later...";

  try {
    const response = await browser.runtime.sendMessage({
      type: "GET_WATCH_LATER",
    });

    if (!response.success) {
      throw new Error("Failed to load Watch Later.");
    }

    renderWatchLater(response.videos);
  } catch (error) {
    list.textContent = error.message;
  }
}

function renderWatchLater(videos) {
  const list = document.getElementById("watch-later-list");
  list.replaceChildren();

  if (videos.length === 0) {
    list.textContent = "No videos saved for later.";
    return;
  }

  videos.forEach((video) => {
    const item = document.createElement("article");

    const thumbnail = document.createElement("img");
    thumbnail.src = video.thumbnail;
    thumbnail.alt = video.title;

    const title = document.createElement("a");
    title.href = browser.runtime.getURL(
      `subscriptions/player.html?videoId=${encodeURIComponent(video.id)}`,
    );
    title.textContent = video.title;

    const channel = document.createElement("p");
    channel.textContent = video.channel?.name || "Unknown channel";

    const removeButton = document.createElement("button");
    removeButton.textContent = "Remove";

    removeButton.addEventListener("click", async () => {
      removeButton.disabled = true;

      try {
        const response = await browser.runtime.sendMessage({
          type: "REMOVE_FROM_WATCH_LATER",
          id: video.id,
        });

        if (!response.success) {
          throw new Error("Could not remove video.");
        }

        item.remove();

        if (list.children.length === 0) {
          list.textContent = "No videos saved for later.";
        }
      } catch (error) {
        removeButton.disabled = false;
        console.error(error);
      }
    });

    item.append(thumbnail, title, channel, removeButton);
    list.appendChild(item);
  });
}

// Click event listeners
dashboardButtons.forEach((button) => {
  button.addEventListener("click", () => {
    const pageId = button.dataset.page;
    showPage(pageId);
    if (pageId === "feed") {
      loadFeed();
    }

    if (pageId === "history") {
      loadHistory();
    }

    if (pageId === "watch-later") {
      loadWatchLater();
    }
  });
});

backButtons.forEach((button) => {
  button.addEventListener("click", () => {
    showPage("dashboard");
  });
});

// Load functions
loadChannels();
loadTheme();

// Restore current page after refresh
const currentPage = window.location.hash.slice(1);

if (currentPage) {
  showPage(currentPage);
} else {
  showPage("dashboard");
}

window.addEventListener("hashchange", () => {
  const currentPage = window.location.hash.slice(1);
  showPage(currentPage);
});

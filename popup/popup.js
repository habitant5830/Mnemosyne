const videoList = document.getElementById("video-list");
const searchInput = document.getElementById("search");
const archiveCount = document.getElementById("archive-count");
const themeToggle = document.getElementById("theme-toggle");
const colorSchemeToggle = document.getElementById("color-scheme-toggle");
const colorSchemePopover = document.getElementById("color-scheme-popover");
const colorSchemeOptions = document.getElementById("color-scheme-options");

let videos = [];

function getChannelName(channel) {
  return typeof channel === "string"
    ? channel
    : channel?.name || "Unknown channel";
}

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

// Backup and restore
const exportButton = document.getElementById("export-backup");
const importButton = document.getElementById("import-backup");
const backupFile = document.getElementById("backup-file");
const backupStatus = document.getElementById("backup-status");

function setBackupStatus(message) {
  backupStatus.textContent = message;
}

exportButton.addEventListener("click", async () => {
  exportButton.disabled = true;
  setBackupStatus("Preparing backup...");

  try {
    const response = await browser.runtime.sendMessage({
      type: "EXPORT_BACKUP",
    });

    if (!response?.success) {
      throw new Error(response?.error || "Export failed");
    }

    const backup = response.backup;

    const blob = new Blob([JSON.stringify(backup, null, 2)], {
      type: "application/json",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    const date = new Date().toISOString().slice(0, 10);

    link.href = url;
    link.download = `mnemosyne-backup-${date}.json`;

    document.body.append(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);

    setBackupStatus(`Backup exported: ${backup.videos.length} videos.`);
  } catch (error) {
    setBackupStatus(`Export failed: ${error.message}`);
  } finally {
    exportButton.disabled = false;
  }
});

importButton.addEventListener("click", () => {
  backupFile.click();
});

backupFile.addEventListener("change", async () => {
  const file = backupFile.files[0];

  if (!file) return;

  importButton.disabled = true;
  setBackupStatus("Validating backup...");

  try {
    const text = await file.text();
    const backup = JSON.parse(text);

    const response = await browser.runtime.sendMessage({
      type: "IMPORT_BACKUP",
      backup,
    });

    if (!response?.success) {
      throw new Error(response?.error || "Restore failed");
    }

    setBackupStatus(
      `Restore complete: ${response.added} added, ${response.merged} merged.`,
    );

    await loadArchive();
    await loadOverview();
  } catch (error) {
    setBackupStatus(`Restore failed: ${error.message}`);
  } finally {
    importButton.disabled = false;
    backupFile.value = "";
  }
});

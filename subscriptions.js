const exportJsonButton = document.getElementById("export-json");
const exportCsvButton = document.getElementById("export-csv");
const importJsonButton = document.getElementById("import-json");
const importCsvButton = document.getElementById("import-csv");

const jsonFileInput = document.getElementById("json-file");
const csvFileInput = document.getElementById("csv-file");
const statusMessage = document.getElementById("status-message");

const exportArchiveButton = document.getElementById("export-archive");
const importArchiveButton = document.getElementById("import-archive");
const archiveFileInput = document.getElementById("archive-file");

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

loadTheme();

function showStatus(message, success = true) {
  statusMessage.textContent = message;
  statusMessage.dataset.status = success ? "success" : "error";
}

async function getChannels() {
  const response = await browser.runtime.sendMessage({
    type: "EXPORT_CHANNELS",
  });

  if (!response?.success) {
    throw new Error(response?.error || "Could not retrieve subscriptions.");
  }

  return response.channels;
}

function downloadFile(content, filename, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = filename;

  document.body.append(link);
  link.click();
  link.remove();

  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function getFilename(extension) {
  const date = new Date().toISOString().slice(0, 10);
  return `mnemosyne-subscriptions-${date}.${extension}`;
}

async function exportJson() {
  const channels = await getChannels();

  downloadFile(
    JSON.stringify(channels, null, 2),
    getFilename("json"),
    "application/json",
  );

  showStatus(`${channels.length} subscription(s) exported as JSON.`);
}

function escapeCsv(value) {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

async function exportCsv() {
  const channels = await getChannels();

  const rows = [
    ["Channel ID", "Channel Name", "Channel URL", "Subscribed At"],
    ...channels.map((channel) => [
      channel.id,
      channel.name,
      channel.url,
      channel.subscribed_at,
    ]),
  ];

  const csv = rows.map((row) => row.map(escapeCsv).join(",")).join("\r\n");

  downloadFile("\uFEFF" + csv, getFilename("csv"), "text/csv;charset=utf-8");

  showStatus(`${channels.length} subscription(s) exported as CSV.`);
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;

  text = text.replace(/^\uFEFF/, "");

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (char !== "\r") {
      field += char;
    }
  }

  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }

  if (!rows.length) {
    throw new Error("The CSV file is empty.");
  }

  const headers = rows.shift().map((header) => header.trim().toLowerCase());
  const idIndex = headers.indexOf("channel id");
  const nameIndex = headers.indexOf("channel name");
  const dateIndex = headers.indexOf("subscribed at");

  if (idIndex === -1) {
    throw new Error("CSV file is missing the Channel ID column.");
  }

  return rows
    .filter((values) => values[idIndex]?.trim())
    .map((values) => ({
      id: values[idIndex].trim(),
      name: values[nameIndex]?.trim() || "Unknown channel",
      subscribed_at: values[dateIndex]?.trim() || new Date().toISOString(),
    }));
}

async function importChannels(channels) {
  const response = await browser.runtime.sendMessage({
    type: "IMPORT_CHANNELS",
    channels,
  });

  if (!response?.success) {
    throw new Error(response?.error || "Import failed.");
  }

  return response.imported;
}

async function importJson(file) {
  const text = await file.text();
  const channels = JSON.parse(text);

  if (!Array.isArray(channels)) {
    throw new Error("Invalid subscription backup file.");
  }

  return importChannels(channels);
}

async function importCsv(file) {
  const text = await file.text();
  const channels = parseCsv(text);

  return importChannels(channels);
}

async function exportArchive() {
  showStatus("Preparing archive backup...");

  const response = await browser.runtime.sendMessage({
    type: "EXPORT_BACKUP",
  });

  if (!response?.success) {
    throw new Error(response?.error || "Archive export failed.");
  }

  const backup = response.backup;
  const date = new Date().toISOString().slice(0, 10);

  downloadFile(
    JSON.stringify(backup, null, 2),
    `mnemosyne-backup-${date}.json`,
    "application/json",
  );

  showStatus(`Archive exported: ${backup.videos.length} videos.`);
}

async function importArchive(file) {
  showStatus("Validating archive backup...");

  const backup = JSON.parse(await file.text());

  const response = await browser.runtime.sendMessage({
    type: "IMPORT_BACKUP",
    backup,
  });

  if (!response?.success) {
    throw new Error(response?.error || "Archive restore failed.");
  }

  showStatus(
    `Restore complete: ${response.added} added, ${response.merged} merged.`,
  );
}

async function runAction(action) {
  const buttons = [
    exportJsonButton,
    exportCsvButton,
    importJsonButton,
    importCsvButton,
    exportArchiveButton,
    importArchiveButton,
  ];

  buttons.forEach((button) => {
    button.disabled = true;
  });

  try {
    await action();
  } catch (error) {
    showStatus(error.message || "Something went wrong.", false);
  } finally {
    buttons.forEach((button) => {
      button.disabled = false;
    });
  }
}

exportJsonButton.addEventListener("click", () => {
  runAction(exportJson);
});

exportCsvButton.addEventListener("click", () => {
  runAction(exportCsv);
});

importJsonButton.addEventListener("click", () => {
  jsonFileInput.click();
});

importCsvButton.addEventListener("click", () => {
  csvFileInput.click();
});

jsonFileInput.addEventListener("change", () => {
  const file = jsonFileInput.files[0];

  if (file) {
    runAction(async () => {
      const imported = await importJson(file);
      showStatus(`${imported} subscription(s) imported successfully.`);
    });
  }

  jsonFileInput.value = "";
});

csvFileInput.addEventListener("change", () => {
  const file = csvFileInput.files[0];

  if (file) {
    runAction(async () => {
      const imported = await importCsv(file);
      showStatus(`${imported} subscription(s) imported successfully.`);
    });
  }

  csvFileInput.value = "";
});

exportArchiveButton.addEventListener("click", () => {
  runAction(exportArchive);
});

importArchiveButton.addEventListener("click", () => {
  archiveFileInput.click();
});

archiveFileInput.addEventListener("change", () => {
  const file = archiveFileInput.files[0];

  if (file) {
    runAction(() => importArchive(file));
  }

  archiveFileInput.value = "";
});

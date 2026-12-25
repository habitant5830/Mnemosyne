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
  let justClosedQuote = false;

  text = text.replace(/^\uFEFF/, "");

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
        justClosedQuote = true;
      } else {
        field += char;
      }
    } else if (
      justClosedQuote &&
      char !== "," &&
      char !== "\n" &&
      char !== "\r"
    ) {
      throw new Error("Unexpected characters after quotation marks");
    } else if (char === '"') {
      if (field.length === 0) {
        quoted = true;
      } else {
        throw new Error("Unexpected quotation mark in CSV.");
      }
    } else if (char === ",") {
      justClosedQuote = false;
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") {
        i++;
      }
      justClosedQuote = false;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (char !== "\r") {
      field += char;
    }
  }

  if (quoted === true) {
    throw new Error("CSV contains unclosed quotation mark");
  }

  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }

  if (!rows.length) {
    throw new Error("The CSV file is empty.");
  }

  const headers = rows.shift().map((header) => header.trim().toLowerCase());
  if (new Set(headers).size !== headers.length) {
    throw new Error("CSV contains duplicate column headers.");
  }
  if (rows.length === 0) {
    throw new Error("CSV contains no subscription");
  }

  const idIndex = headers.indexOf("channel id");
  const nameIndex = headers.indexOf("channel name");
  const dateIndex = headers.indexOf("subscribed at");
  const urlIndex = headers.indexOf("channel url");

  if (idIndex === -1) {
    throw new Error("CSV file is missing the Channel ID column.");
  }

  const nonEmptyRows = rows.filter((values) =>
    values.some((value) => value.trim()),
  );

  if (nonEmptyRows.some((values) => values.length !== headers.length)) {
    throw new Error("CSV contains a row with an incorrect number of columns.");
  }

  return nonEmptyRows
    .filter((values) => values[idIndex]?.trim())
    .map((values) => ({
      id: values[idIndex].trim(),
      name: values[nameIndex]?.trim() || "Unknown channel",
      subscribed_at: values[dateIndex]?.trim() || new Date().toISOString(),
      url: values[urlIndex]?.trim() || "",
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

  return response;
}

async function importJson(file) {
  const text = await file.text();
  const channels = JSON.parse(text);
  console.log("Parsed data:", channels);
  console.log("Is array:", Array.isArray(channels));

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
      const result = await importJson(file);
      showStatus(
        `imported : ${result.imported}
        Invalid : ${result.invalid}
        Duplicates : ${result.duplicateChannels}
        ${result.imported > 0 ? "Import completed." : "No new subscriptions imported."}`,
      );
    });
  }

  jsonFileInput.value = "";
});

csvFileInput.addEventListener("change", () => {
  const file = csvFileInput.files[0];

  if (file) {
    runAction(async () => {
      const result = await importCsv(file);
      showStatus(
        `imported : ${result.imported}
        Invalid : ${result.invalid}
        Duplicates : ${result.duplicateChannels}
        ${result.imported > 0 ? "Import completed." : "No new subscriptions imported."}`,
      );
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

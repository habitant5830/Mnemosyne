const uniqueVideos = document.getElementById("stat-videos");
const totalVisits = document.getElementById("stat-visits");
const repeatVisits = document.getElementById("stat-repeats");
const annotatedVideos = document.getElementById("stat-annotated");
const consentRejections = document.getElementById("stat-consent-rejections");

console.log(
  uniqueVideos,
  totalVisits,
  repeatVisits,
  annotatedVideos,
  consentRejections,
);

uniqueVideos.textContent = 42;
totalVisits.textContent = 22;
repeatVisits.textContent = 32;
annotatedVideos.textContent = 56;
consentRejections.textContent = 63;

async function loadTheme() {
  const prefs = await browser.storage.local.get([
    "mnemosyne_theme",
    "mnemosyne_color_scheme",
  ]);
  const theme = prefs.mnemosyne_theme || "light";
  const colorScheme = prefs.mnemosyne_color_scheme || "ocean";

  document.body.classList.toggle("light", theme === "light");
  document.body.dataset.scheme = colorScheme;
}

loadTheme();

browser.storage.onChanged.addListener((changes, areaName) => {
  if (
    areaName === "local" &&
    (changes.mnemosyne_theme || changes.mnemosyne_color_scheme)
  ) {
    loadTheme();
  }
});

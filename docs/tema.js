// Light unless the player chose dark or the device's own setting. Loaded in the page's head, so the right colours are there from the start.
const darkDevice = matchMedia("(prefers-color-scheme: dark)");
function setTheme(theme) {
  const root = document.documentElement;
  root.dataset.theme = theme === "dark" || theme === "device" ? theme : "light";
  const dark = theme === "dark" || (theme === "device" && darkDevice.matches);
  document.querySelector('meta[name="theme-color"]').content = dark ? "#0f1a14" : "#FAF6ED"; // the browser's own bar on phones
}
darkDevice.addEventListener("change", () => setTheme(document.documentElement.dataset.theme));
try {
  setTheme(JSON.parse(localStorage.getItem("tautan:v1"))?.settings?.theme);
} catch {
  setTheme("light"); // damaged or blocked storage
}

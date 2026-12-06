// Runs in <head> before the page paints, so a saved Light or Dark choice shows with no flash.
// app.js owns the menu and saving; this only reads the stored choice.
try {
  const choice = localStorage.getItem("uni-ielts:theme:v1");
  if (choice === "light" || choice === "dark") document.documentElement.dataset.theme = choice;
} catch { /* storage blocked: follow the device */ }

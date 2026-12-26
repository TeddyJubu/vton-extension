import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "wxt";

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  hooks: {
    "entrypoints:found": (wxt, entries) => {
      if (wxt.config.mode === "replay") return;
      const index = entries.findIndex((entry) => entry.name === "offline-replay");
      if (index !== -1) entries.splice(index, 1);
    },
  },
  vite: () => ({ plugins: [tailwindcss()] }),
  manifest: {
    name: "VTON — Fitting Room",
    minimum_chrome_version: "116",
    permissions: ["storage", "sidePanel", "contextMenus", "activeTab", "scripting"],
    host_permissions: [
      "https://fal.run/*",
      // Free key check only; renders go to fal.run.
      "https://api.fal.ai/*",
      "https://api.meta.ai/*",
    ],
    optional_host_permissions: ["https://*/*", "http://*/*"],
    action: { default_title: "Open VTON Fitting Room" },
  },
});

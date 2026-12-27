import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "wxt";

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  hooks: {
    "entrypoints:found": (wxt, entries) => {
      if (wxt.config.mode === "replay") return;
      for (let i = entries.length - 1; i >= 0; i--) {
        if (["offline-replay", "live-lab"].includes(entries[i]!.name)) entries.splice(i, 1);
      }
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

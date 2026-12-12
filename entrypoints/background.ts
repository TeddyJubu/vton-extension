import { defineBackground } from "wxt/utils/define-background";

export default defineBackground(() => {
  chrome.runtime.onInstalled.addListener(() => {
    chrome.contextMenus.create({
      id: "packet",
      title: "Save to VTON packet",
      contexts: ["image"],
    });
    chrome.contextMenus.create({
      id: "model",
      title: "Use as VTON model",
      contexts: ["image"],
    });
  });
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (!tab || !info.srcUrl) return;
    chrome.sidePanel.open({ windowId: tab.windowId });
    const key = `capture:${tab.windowId}:${crypto.randomUUID()}`;
    chrome.storage.session
      .set({ [key]: { url: info.srcUrl, model: info.menuItemId === "model" } })
      .then(() => chrome.runtime.sendMessage("capture"))
      .catch(() => {});
  });
});

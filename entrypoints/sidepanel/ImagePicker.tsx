import { Scan } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { setPagePicker } from "../../src/image-picker";
import { toast } from "../../src/components/ui/toaster";

function isScriptableWebUrl(url?: string) {
  if (!url) return true;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
    if (
      parsed.hostname === "chromewebstore.google.com" ||
      (parsed.hostname === "chrome.google.com" &&
        parsed.pathname.startsWith("/webstore"))
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function ImagePicker({
  onPickImage,
}: {
  onPickImage: (url: string) => void;
}) {
  const [active, setActive] = useState(false);
  const [pending, setPending] = useState(false);
  const tabId = useRef<number | undefined>(undefined);
  const onPickRef = useRef(onPickImage);
  onPickRef.current = onPickImage;

  const stop = async () => {
    const id = tabId.current;
    tabId.current = undefined;
    setActive(false);
    if (id !== undefined) {
      await chrome.scripting
        .executeScript({
          target: { tabId: id },
          func: setPagePicker,
          args: [false],
        })
        .catch(() => {});
    }
  };

  useEffect(() => {
    const onMessage = (
      message: unknown,
      sender: chrome.runtime.MessageSender,
    ) => {
      if (tabId.current === undefined || sender.tab?.id !== tabId.current) {
        return;
      }
      const payload = message as { type?: string; url?: unknown };
      if (payload?.type === "atelier-picker-stopped") {
        tabId.current = undefined;
        setActive(false);
      } else if (
        payload?.type === "atelier-picker-picked" &&
        typeof payload.url === "string" &&
        payload.url
      ) {
        tabId.current = undefined;
        setActive(false);
        onPickRef.current(payload.url);
      }
    };
    const changed = () => {
      void stop();
    };
    chrome.runtime.onMessage.addListener(onMessage);
    chrome.tabs.onActivated.addListener(changed);
    const updated = (id: number, change: { status?: string }) => {
      if (id === tabId.current && change.status === "loading") void stop();
    };
    chrome.tabs.onUpdated.addListener(updated);
    return () => {
      chrome.runtime.onMessage.removeListener(onMessage);
      chrome.tabs.onActivated.removeListener(changed);
      chrome.tabs.onUpdated.removeListener(updated);
      void stop();
    };
  }, []);

  const toggle = async () => {
    setPending(true);
    try {
      if (tabId.current !== undefined) return await stop();
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      if (tab?.id === undefined || !isScriptableWebUrl(tab.url)) {
        toast.error(
          "Open a regular webpage, then click the picker to select an image.",
        );
        return;
      }

      const inject = (id: number) =>
        chrome.scripting.executeScript({
          target: { tabId: id },
          func: setPagePicker,
          args: [true],
        });

      let activeTabId = tab.id;
      try {
        await inject(activeTabId);
      } catch {
        const origins = tab.url
          ? [`${new URL(tab.url).origin}/*`]
          : ["https://*/*", "http://*/*"];
        const alreadyGranted = await chrome.permissions
          .contains({ origins })
          .catch(() => false);
        if (alreadyGranted) {
          toast.error(
            "Open a regular webpage, then click the picker to select an image.",
          );
          return;
        }
        const granted = await chrome.permissions
          .request({ origins })
          .catch(() => false);
        if (!granted) {
          toast.error(
            "Allow site access when prompted to pick images from this page.",
          );
          return;
        }
        const [freshTab] = await chrome.tabs.query({
          active: true,
          currentWindow: true,
        });
        if (freshTab?.id === undefined || !isScriptableWebUrl(freshTab.url)) {
          toast.error(
            "Open a regular webpage, then click the picker to select an image.",
          );
          return;
        }
        activeTabId = freshTab.id;
        await inject(activeTabId);
      }

      tabId.current = activeTabId;
      setActive(true);
      toast.success("Click an image on the page to add it. Press Esc to exit.");
    } catch {
      toast.error(
        "Open a regular webpage, then click the picker to select an image.",
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <button
      type="button"
      className="topbar-icon-btn"
      aria-label="Pick an image from this page"
      title={active ? "Stop image picker" : "Pick an image from this page"}
      aria-pressed={active}
      disabled={pending}
      onClick={() => void toggle()}
    >
      <Scan aria-hidden="true" />
    </button>
  );
}

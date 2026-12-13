import { Scan } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { setPagePicker } from "../../src/image-picker";
import { toast } from "../../src/components/ui/toaster";

export function ImagePicker() {
  const [active, setActive] = useState(false);
  const [pending, setPending] = useState(false);
  const tabId = useRef<number | undefined>(undefined);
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
    const stopped = (
      message: unknown,
      sender: chrome.runtime.MessageSender,
    ) => {
      if (
        (message as { type?: string })?.type === "atelier-picker-stopped" &&
        sender.tab?.id === tabId.current
      ) {
        tabId.current = undefined;
        setActive(false);
      }
    };
    const changed = () => {
      void stop();
    };
    chrome.runtime.onMessage.addListener(stopped);
    chrome.tabs.onActivated.addListener(changed);
    const updated = (id: number, change: { status?: string }) => {
      if (id === tabId.current && change.status === "loading") void stop();
    };
    chrome.tabs.onUpdated.addListener(updated);
    return () => {
      chrome.runtime.onMessage.removeListener(stopped);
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
      if (tab?.id === undefined) throw Error("No active tab");
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: setPagePicker,
        args: [true],
      });
      tabId.current = tab.id;
      setActive(true);
      toast.success("Hover an image on the page. Press Esc to exit.");
    } catch {
      toast.error(
        "Open a regular webpage, click the VTON toolbar icon to allow access, then try the picker again.",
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

import {
  ArrowUpRight,
  Download,
  ImagePlus,
  LockKeyhole,
  MessageSquarePlus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import type { ActiveStagedHandle } from "../../src/agent-bridge";
import { Button } from "../../src/components/ui/button";
import { StylistIcon } from "../../src/components/ui/stylist-icon";
import { Toaster, toast } from "../../src/components/ui/toaster";
import {
  collection,
  listen,
  NeedsAccess,
  normalize,
  remove,
  save,
  saveSample,
  type Item,
} from "../../src/images";
import logo from "../../src/logo.svg";
import { findPerson } from "../../src/person";
import {
  editComment,
  maxSceneItems,
  MissingKeys,
  NeedsCredit,
  readKey,
  remixLook,
  render,
  type CommentTurn,
  type PhotoComment,
} from "../../src/render";
import type {
  GenerationEntry,
  ObservedDelta,
  StylistActions,
  StylistLiveContext,
} from "../../src/stylist-types";
import { decoded, smoothly } from "../../src/smooth";
import {
  applyStudioTheme,
  DEFAULT_THEME,
  loadSavedTheme,
  saveTheme,
  type StudioThemeConfig,
} from "../../src/theme";
import { ClothesRail } from "./ClothesRail";
import { ImagePicker } from "./ImagePicker";
import { outfitColor } from "./folderColor";
import { StageView } from "./StageView";
import "./style.css";
import "./studio.css";

const Inspector = lazy(() =>
  import("./Inspector").then((m) => ({ default: m.Inspector })),
);
const ConnectKeys = lazy(() =>
  import("./ConnectKeys").then((m) => ({ default: m.ConnectKeys })),
);
const StylistSheet = lazy(() =>
  import("./StylistSheet").then((m) => ({ default: m.StylistSheet })),
);
const SettingsSheet = lazy(() =>
  import("./SettingsSheet").then((m) => ({ default: m.SettingsSheet })),
);
const WardrobeDrawer = lazy(() =>
  import("./WardrobeDrawer").then((m) => ({ default: m.WardrobeDrawer })),
);
const PaperConfetti = lazy(() =>
  import("./PaperConfetti").then((m) => ({ default: m.PaperConfetti })),
);

// UI-SDK agent/history/observe stay out of the first-paint chunk; the module
// (and its single module-scope agent) loads once, after first paint or on use.
const loadBridge = () => import("../../src/agent-bridge");

/**
 * Decides WHEN the UI-SDK agent bridge (~98 KB: agent, history, observe) loads.
 * Call `start` at most once; return a cleanup that cancels anything still pending.
 * Callers that need the bridge (undo, staging, Stylist actions) always await
 * loadBridge() themselves, so a late start never breaks them. Only human edits
 * made before `start` runs go unrecorded in history and the Stylist's context.
 */
function scheduleBridgeLoad(start: () => void): () => void {
  // ponytail: loads at first idle. Loading on first pointerdown/keydown instead saves ~98 KB for
  // view-only sessions but leaves the first human edit unrecorded.
  const idle = requestIdleCallback(start, { timeout: 1500 });
  return () => cancelIdleCallback(idle);
}

/** Mount a sheet only once it is first opened, then keep it mounted. */
function useOpenedOnce(open: boolean) {
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);
  return opened;
}

const SETUP_KEY = "atelier.setup";
const MAX_GENERATIONS = 10;

type SetupState = "loading" | "connect" | "reconnect" | "ready";

async function resolveInitialSetup(): Promise<SetupState> {
  const [fal, muse, stored] = await Promise.all([
    readKey("fal").catch(() => ""),
    readKey("muse").catch(() => ""),
    chrome.storage.local.get([SETUP_KEY, "atelier.guide"]).catch(() => ({})),
  ]);
  if (fal && muse) return "ready";
  const record = stored as Record<string, unknown>;
  if (record[SETUP_KEY] === "skipped" || record["atelier.guide"] === "done") {
    return "ready";
  }
  return "connect";
}

function saveSetupSkipped() {
  void chrome.storage.local.set({ [SETUP_KEY]: "skipped" }).catch(() => {});
}

function App() {
  const [setup, setSetup] = useState<SetupState>("loading");
  const [hasKeys, setHasKeys] = useState({ fal: false, muse: false });
  const [theme, setTheme] = useState<StudioThemeConfig>(DEFAULT_THEME);
  const [outfitAccent, setOutfitAccent] = useState<string | undefined>(
    undefined,
  );

  // Core studio state
  const [model, setModel] = useState("");
  const [result, setResult] = useState("");
  const [preview, setPreview] = useState(false);
  const [splitMode, setSplitMode] = useState(false);
  const [checking, setChecking] = useState(false);
  const [placementUi, setPlacementUi] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [selected, setSelected] = useState<Item[]>([]);
  const [generations, setGenerations] = useState<GenerationEntry[]>([]);

  // Contextual overlays & drawers (all hidden at rest)
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [stylistOpen, setStylistOpen] = useState(false);
  const [stylistInitialPrompt, setStylistInitialPrompt] = useState<
    string | undefined
  >(undefined);
  const [inspected, setInspected] = useState<
    { item: Item; autoExtract?: boolean } | undefined
  >(undefined);

  // Point-and-edit comments (contextual after try-on)
  const [commentPhoto, setCommentPhoto] = useState<
    HTMLImageElement | undefined
  >(undefined);
  const [commentThread, setCommentThread] = useState<number | undefined>(
    undefined,
  );
  const [threads, setThreads] = useState<CommentTurn[][]>([]);

  // Alerts, permissions, celebrations, UI-SDK staging & observations
  const [error, showError] = useState<Error | undefined>(undefined);
  const errorRef = useRef<Error | undefined>(undefined);
  const setError = useCallback((next?: Error) => {
    if (errorRef.current === next) return;
    errorRef.current = next;
    void smoothly("studio", () => showError(next));
  }, []);
  const [accessModel, setAccessModel] = useState(false);
  const [celebration, setCelebration] = useState(0);
  const [stagedHandle, setStagedHandle] = useState<ActiveStagedHandle | null>(
    null,
  );
  const [observedDeltas, setObservedDeltas] = useState<ObservedDelta[]>([]);
  const stylistMounted = useOpenedOnce(stylistOpen);
  const settingsMounted = useOpenedOnce(settingsOpen);
  const drawerMounted = useOpenedOnce(drawerOpen);

  const controller = useRef<AbortController | null>(null);
  const modelInput = useRef<HTMLInputElement>(null);
  const itemInput = useRef<HTMLInputElement>(null);
  const photoRef = useRef<HTMLImageElement>(null);
  const editTrigger = useRef<HTMLButtonElement>(null);
  const revision = useRef(0);
  const generationId = useRef(0);
  const sampleSeeded = useRef(false);

  const busy = Boolean(placementUi);
  // A new try-on always uses the original, not the last rendered look.
  const stageResult = selected.length ? "" : result;
  const visiblePhoto = preview && stageResult ? stageResult : model;
  const finishCelebration = useCallback(() => setCelebration(0), []);

  const refreshKeys = useCallback(async () => {
    const [fal, muse] = await Promise.all([
      readKey("fal").catch(() => ""),
      readKey("muse").catch(() => ""),
    ]);
    setHasKeys({ fal: Boolean(fal), muse: Boolean(muse) });
  }, []);

  // Theme apply + persist
  const handleApplyTheme = useCallback((next: StudioThemeConfig) => {
    const apply = () => {
      setTheme(next);
      applyStudioTheme(next);
    };
    // Accent changes can stream from a color picker, so only light/dark blends.
    if (next.mode === document.documentElement.dataset.theme) apply();
    else void smoothly("theme", apply);
    void saveTheme(next);
  }, []);

  useEffect(() => {
    applyStudioTheme(theme);
  }, [theme]);

  // Initial mount: theme, keys, setup, saved clothes (+ sample dress if empty), observer, right-click capture
  useEffect(() => {
    void resolveInitialSetup().then(setSetup, () => setSetup("connect"));
    void refreshKeys();
    void loadSavedTheme().then((saved) => {
      setTheme(saved);
      applyStudioTheme(saved);
    });

    void collection()
      .then(async (existing) => {
        if (existing.length > 0) {
          setItems(existing);
          return;
        }
        if (sampleSeeded.current) return;
        sampleSeeded.current = true;
        try {
          const response = await fetch("/sample-dress.jpg");
          const blob = await response.blob();
          const src = await normalize(
            new File([blob], "sample-dress.jpg", { type: blob.type || "image/jpeg" }),
          );
          await saveSample(src);
          setItems(await collection());
        } catch {
          // Non-fatal if sample asset unavailable.
        }
      })
      .catch(setError);

    let cancelled = false;
    let stopObs: (() => void) | undefined;
    let stopStaged: (() => void) | undefined;
    const cancelSchedule = scheduleBridgeLoad(
      () =>
        void loadBridge().then((bridge) => {
          if (cancelled) return;
          stopObs = bridge.startStudioObserver(() => {
            setObservedDeltas(bridge.peekObservedChanges());
          });
          stopStaged = bridge.subscribeStagedHandle((handle) => {
            void smoothly("studio", () => setStagedHandle(handle));
          });
        }),
    );

    return () => {
      cancelled = true;
      cancelSchedule();
      controller.current?.abort();
      stopObs?.();
      stopStaged?.();
    };
  }, [refreshKeys]);

  // Refresh key status whenever Settings or ConnectKeys closes
  useEffect(() => {
    if (!settingsOpen && setup === "ready") {
      void refreshKeys();
    }
  }, [settingsOpen, setup, refreshKeys]);

  // Global Cmd/Ctrl+K shortcut toggles the Stylist GenUI Sheet
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        if (setup !== "ready" || settingsOpen || drawerOpen || inspected) return;
        event.preventDefault();
        setStylistOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setup, settingsOpen, drawerOpen, inspected]);

  // Extract dominant accent color whenever the visible photo changes
  useEffect(() => {
    if (!visiblePhoto) {
      setOutfitAccent(undefined);
      return;
    }
    const img = new Image();
    img.src = visiblePhoto;
    img
      .decode()
      .then(() => {
        const tone = outfitColor(img);
        if (tone) setOutfitAccent(tone);
      })
      .catch(() => {});
  }, [visiblePhoto]);

  const cancelRender = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
    void smoothly("studio", () => {
      setPlacementUi("");
      setCommentPhoto(undefined);
    });
  }, []);

  const replaceModel = useCallback(
    (src: string) => {
      cancelRender();
      setError(undefined);
      void loadBridge().then((bridge) => bridge.studioHistory.clear());
      void smoothly("studio", () => {
        setChecking(false);
        setThreads([]);
        setCommentThread(undefined);
        setGenerations([]);
        setResult("");
        setPreview(false);
        setSplitMode(false);
        if (!src) setOutfitAccent(undefined);
        setModel(src);
      });
    },
    [cancelRender, setError],
  );

  const importPhoto = useCallback(
    async (
      input: File | string,
      isModel: boolean,
      store: (src: string) => Promise<void> = save,
    ) => {
      setError(undefined);
      const version = isModel ? ++revision.current : 0;
      try {
        const src = await normalize(input);
        if (isModel) {
          if (version !== revision.current) return;
          setChecking(true);
          const person = await findPerson(src).catch((cause) => {
            console.warn("Could not check the photo for a person.", cause);
          });
          if (version !== revision.current) return;
          if (person === "none") {
            throw Error(
              "No person found in that photo. Choose one that shows a person with a clear face.",
            );
          }
          await decoded(src);
          if (version !== revision.current) return;
          replaceModel(src);
          toast.success("Photo added");
        } else {
          await store(src);
          const next = await collection();
          void smoothly("clothes", () => setItems(next));
          toast.success(
            setup === "ready" ? "Added to wardrobe" : "Saved for later",
          );
        }
      } catch (e) {
        if (!isModel || version === revision.current) {
          if (isModel) setChecking(false);
          setAccessModel(isModel);
          setError(e as Error);
        }
      }
    },
    [replaceModel, setup],
  );

  // Listen for right-click Chrome context menu captures.
  const importPhotoRef = useRef(importPhoto);
  importPhotoRef.current = importPhoto;
  useEffect(() => {
    return listen((url, isModel) => {
      void importPhotoRef.current(url, isModel);
    });
  }, []);

  const toggleItem = useCallback(
    (item: Item, pressed: boolean, smooth = true) => {
      if (busy || checking || inspected) return;
      if (commentPhoto) {
        setError(Error("Finish or close your detail edit first."));
        return;
      }
      if (pressed && selected.length >= maxSceneItems) {
        if (selected.some((entry) => entry.id === item.id)) return;
        setError(Error(`Try on up to ${maxSceneItems} items. Remove one to add another.`));
        return;
      }
      setError(undefined);
      const apply = () =>
        setSelected((current) => {
          const exists = current.some((entry) => entry.id === item.id);
          if (exists === pressed) return current;
          if (!pressed) return current.filter((entry) => entry.id !== item.id);
          return current.length < maxSceneItems ? [...current, item] : current;
        });
      if (smooth) void smoothly("outfit", apply);
      else apply();
    },
    [busy, checking, inspected, commentPhoto, selected],
  );

  const removeItem = useCallback(async (item: Item) => {
    try {
      await remove(item.id);
      const next = await collection();
      void smoothly("clothes", () => {
        setItems(next);
        setSelected((curr) => curr.filter((entry) => entry.id !== item.id));
      });
    } catch (e) {
      setError(e as Error);
    }
  }, []);

  const downloadImage = useCallback((src: string, filename = "vton-look.png") => {
    if (!src) return;
    const link = document.createElement("a");
    link.href = src;
    link.download = filename;
    link.click();
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setCelebration((c) => c + 1);
    }
    toast.success("Downloaded");
  }, []);

  const stageShowEditAfterRender = useCallback(
    async (stale: () => boolean) => {
      const { stageStudioControls, studioAgent } = await loadBridge();
      const control = studioAgent
        .snapshot()
        .find((c) => c.label === "Show edit");
      if (!control) {
        setPreview(true);
        return;
      }
      const staged = await stageStudioControls("AI render applied", [
        { ref: control.ref, key: "pressed", value: true },
      ]);
      // A render is already confirmed, including the no-op fallback.
      staged.keep();
      if (!stale() && !staged.appliedCount) setPreview(true);
    },
    [],
  );

  const runTryOn = useCallback(
    async (overrideItems?: Item[]) => {
      const targetItems = overrideItems ?? selected;
      if (!targetItems.length || controller.current) return;
      if (!model) {
        modelInput.current?.click();
        return;
      }
      setError(undefined);
      const job = new AbortController();
      controller.current = job;
      const stale = () => job.signal.aborted || controller.current !== job;
      void smoothly("studio", () =>
        setPlacementUi('root = Placement("Analyze")'),
      );

      try {
        const base = model;
        const image = await render(
          base,
          targetItems.map((item) => item.src),
          (nextUi) => {
            if (!stale()) setPlacementUi(nextUi);
          },
          job.signal,
        );
        if (stale() || !image) return;
        await decoded(image);
        if (stale()) return;

        const nextGen: GenerationEntry = {
          id: ++generationId.current,
          src: image,
          at: Date.now(),
          label:
            targetItems.length === 1
              ? `Look ${generationId.current}`
              : `${targetItems.length}-item look`,
          source: "tryon",
        };

        flushSync(() => {
          setResult(image);
          setPreview(false);
          setSplitMode(false);
          setCommentPhoto(undefined);
          setSelected([]);
          setGenerations((curr) => [...curr, nextGen].slice(-MAX_GENERATIONS));
        });

        (await loadBridge()).studioHistory.clear();
        toast.success("Look ready");
        await stageShowEditAfterRender(stale);
      } catch (e) {
        if (!stale()) {
          if (e instanceof MissingKeys) {
            void smoothly("studio", () => setSetup("reconnect"));
          } else {
            setError(e as Error);
          }
        }
      } finally {
        if (controller.current === job) {
          controller.current = null;
          void smoothly("studio", () => setPlacementUi(""));
        }
      }
    },
    [model, selected, stageShowEditAfterRender],
  );

  const runPinComment = useCallback(
    async (comment: PhotoComment) => {
      if (controller.current || !visiblePhoto) return;
      setError(undefined);
      const job = new AbortController();
      controller.current = job;
      const stale = () => job.signal.aborted || controller.current !== job;
      void smoothly("studio", () =>
        setPlacementUi('root = Placement("Analyze")'),
      );

      try {
        const sent = Date.now();
        const idx = commentThread ?? threads.length;
        const prev = threads[idx] ?? [];
        const response = await editComment(
          visiblePhoto,
          comment,
          job.signal,
          prev,
        );
        if (!stale() && response.image) await decoded(response.image);
        if (stale()) return;

        const updated = [...threads];
        updated[idx] = [
          ...prev,
          { ...comment, sent, answered: Date.now(), reply: response.reply },
        ];
        setThreads(updated);
        setCommentPhoto(undefined);
        setCommentThread(undefined);

        if (!response.image) {
          toast.info("Stylist note", response.reply);
          return;
        }

        const nextGen: GenerationEntry = {
          id: ++generationId.current,
          src: response.image,
          at: Date.now(),
          label: "Detail edit",
          source: "pin",
        };

        flushSync(() => {
          setResult(response.image!);
          setPreview(true);
          setSplitMode(false);
          setGenerations((curr) => [...curr, nextGen].slice(-MAX_GENERATIONS));
        });
        toast.success("Detail updated");
      } catch (e) {
        if (!stale()) {
          if (e instanceof MissingKeys) {
            setSettingsOpen(true);
          }
          setError(e as Error);
        }
      } finally {
        if (controller.current === job) {
          controller.current = null;
          void smoothly("studio", () => setPlacementUi(""));
        }
      }
    },
    [visiblePhoto, commentThread, threads],
  );

  const applyRemixRender = useCallback(
    async (instruction: string, label = "Remix") => {
      if (controller.current) return;
      const base = visiblePhoto;
      if (!base) {
        setError(Error("Add your photo first before applying a remix."));
        return;
      }
      setStylistOpen(false);
      setError(undefined);
      const job = new AbortController();
      controller.current = job;
      const stale = () => job.signal.aborted || controller.current !== job;
      void smoothly("studio", () =>
        setPlacementUi('root = Placement("Wear")'),
      );

      try {
        const image = await remixLook(base, instruction, job.signal);
        if (!stale()) await decoded(image);
        if (stale()) return;

        const nextGen: GenerationEntry = {
          id: ++generationId.current,
          src: image,
          at: Date.now(),
          label,
          source: "remix",
        };

        flushSync(() => {
          setResult(image);
          setPreview(false);
          setSplitMode(false);
          setSelected([]);
          setGenerations((curr) => [...curr, nextGen].slice(-MAX_GENERATIONS));
        });

        toast.success("Remix ready");
        await stageShowEditAfterRender(stale);
      } catch (e) {
        if (!stale()) {
          if (e instanceof MissingKeys) {
            void smoothly("studio", () => setSetup("reconnect"));
          } else {
            setError(e as Error);
          }
        }
      } finally {
        if (controller.current === job) {
          controller.current = null;
          void smoothly("studio", () => setPlacementUi(""));
        }
      }
    },
    [visiblePhoto, stageShowEditAfterRender],
  );

  const handleUndo = useCallback(async () => {
    if (busy) return;
    const bridge = await loadBridge();
    if (bridge.hasUndoableAgentEntries()) {
      await bridge.undoAgentOnly("mouse");
    }
    if (preview && result) {
      setSplitMode(false);
      setPreview(false);
      toast.info("Showing original photo");
    }
  }, [busy, preview, result]);

  const openComment = useCallback(
    (threadIdx?: number) => {
      if (busy) return;
      setSplitMode(false);
      requestAnimationFrame(() => {
        const img = photoRef.current;
        if (!img?.naturalWidth) {
          setError(Error("Wait for the photo to load."));
          return;
        }
        setError(undefined);
        void smoothly("studio", () => {
          setCommentThread(threadIdx);
          setCommentPhoto(img);
        });
      });
    },
    [busy],
  );

  // Live context & actions provided to all 6 ephemeral GenUI tools
  const stylistLive = useMemo<StylistLiveContext>(
    () => ({
      model,
      result,
      visiblePhoto,
      items,
      selected,
      generations,
      theme,
      outfitAccent,
      hasKeys,
      busy,
      recentChanges: observedDeltas,
    }),
    [
      model,
      result,
      visiblePhoto,
      items,
      selected,
      generations,
      theme,
      outfitAccent,
      hasKeys,
      busy,
      observedDeltas,
    ],
  );

  const stylistActions = useMemo<StylistActions>(
    () => ({
      applyRemixRender,
      stageItemSelection: async (itemIds, note = "Stylist staged items") => {
        const previousSelected = selected;
        const targetSet = new Set(itemIds);
        const nextSelected = items.filter((item) => targetSet.has(item.id));
        if (!nextSelected.length) return;

        // Stage real UI-SDK Toggle controls in ClothesRail when visible, with reversible fallback.
        const { stageStudioControls, studioAgent } = await loadBridge();
        const snapshot = studioAgent.snapshot();
        const changes: Array<{ ref: string; key: string; value: boolean }> = [];
        items.forEach((item, idx) => {
          const label = `Wear item ${idx + 1}`;
          const ctrl = snapshot.find((c) => c.label === label);
          if (!ctrl) return;
          const want = targetSet.has(item.id);
          const isAlready = Boolean(
            (ctrl as { pressed?: boolean }).pressed,
          );
          if (want !== isAlready) {
            changes.push({ ref: ctrl.ref, key: "pressed", value: want });
          }
        });

        await stageStudioControls(note, changes, () => {
          setSelected(previousSelected);
        });
        setSelected(nextSelected);
      },
      selectAndTryItems: async (itemIds) => {
        const targetSet = new Set(itemIds);
        const nextSelected = items.filter((item) => targetSet.has(item.id));
        if (!nextSelected.length) return;
        setSelected(nextSelected);
        setStylistOpen(false);
        await runTryOn(nextSelected);
      },
      saveExtractedItems: async (sources) => {
        if (!sources.length) return;
        await save(...sources);
        const next = await collection();
        void smoothly("clothes", () => setItems(next));
        toast.success(
          `Saved ${sources.length} ${sources.length === 1 ? "piece" : "pieces"} to Clothes`,
        );
      },
      restoreLook: (generationIdToRestore) => {
        const found = generations.find((g) => g.id === generationIdToRestore);
        if (!found) return;
        setSelected([]);
        setResult(found.src);
        setPreview(true);
        setSplitMode(false);
        toast.info("Restored look");
      },
      compareLook: (generationIdToCompare) => {
        const found = generations.find((g) => g.id === generationIdToCompare);
        if (!found) return;
        setSelected([]);
        setResult(found.src);
        setPreview(true);
        setSplitMode(true);
      },
      downloadImage,
      applyTheme: handleApplyTheme,
      revertTheme: (previous) => {
        handleApplyTheme(previous);
        toast.info("Palette reverted");
      },
      openSettings: () => {
        setStylistOpen(false);
        setSettingsOpen(true);
      },
      closeSheet: () => setStylistOpen(false),
      runPrompt: (prompt) => {
        setStylistInitialPrompt(prompt);
        setStylistOpen(true);
      },
      undoAgentChanges: async () => {
        await (await loadBridge()).undoAgentOnly("mouse");
        toast.info("Undid AI changes");
      },
    }),
    [
      applyRemixRender,
      selected,
      items,
      runTryOn,
      generations,
      downloadImage,
      handleApplyTheme,
    ],
  );

  // Adaptive footer state
  const showTryOnCta = Boolean(model && selected.length > 0);
  // While busy the footer stays on "Rendering…", so it changes once, with the photo.
  const showResultCtas = Boolean(model && result && !showTryOnCta && !busy);
  const canUndo = Boolean((preview && stageResult) || stagedHandle);

  const shellStyle = useMemo<CSSProperties>(
    () =>
      theme.matchOutfit && outfitAccent
        ? ({
            "--atelier-accent": outfitAccent,
            "--atelier-accent-soft": `color-mix(in oklab, ${outfitAccent} 16%, transparent)`,
          } as CSSProperties)
        : {},
    [theme.matchOutfit, outfitAccent],
  );

  const connecting =
    setup === "loading" || setup === "connect" || setup === "reconnect";

  const stagingBar = stagedHandle && (
    <div className="staging-bar" role="status">
      <span className="staging-bar__label">
        <Sparkles size={12} aria-hidden="true" />
        {stagedHandle.label}
      </span>
      <div className="staging-bar__actions">
        <button
          type="button"
          className="staging-bar__keep"
          onClick={() => stagedHandle.keep()}
        >
          Keep
        </button>
        <button
          type="button"
          className="staging-bar__revert"
          onClick={() => void stagedHandle.revert()}
        >
          <RotateCcw size={11} aria-hidden="true" /> Revert
        </button>
      </div>
    </div>
  );

  return (
    <>
      <main id="studio-root" className="vton-app" style={shellStyle}>
        {/* Hidden file inputs */}
        <input
          ref={modelInput}
          type="file"
          accept="image/*"
          aria-label="Model file"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void importPhoto(file, true);
          }}
        />
        <input
          ref={itemInput}
          type="file"
          accept="image/*"
          aria-label="Item file"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void importPhoto(file, false);
          }}
        />

        {/* Minimal Top Bar */}
        <header className="vton-topbar">
          <img src={logo} alt="VTON" className="vton-brand__logo" />
          {!connecting && (
            <div className="vton-topbar__actions">
              <ImagePicker onPickImage={(url) => void importPhoto(url, false)} />
              <button
                type="button"
                className={`stylist-trigger ${stylistOpen ? "active" : ""}`}
                aria-label="Open Stylist tools"
                aria-haspopup="dialog"
                aria-keyshortcuts="Meta+k Control+k"
                aria-expanded={stylistOpen}
                onClick={() => setStylistOpen((open) => !open)}
              >
                <StylistIcon size={16} />
                <span>Stylist</span>
                <kbd aria-hidden="true">{navigator.platform.includes("Mac") ? "⌘K" : "Ctrl K"}</kbd>
              </button>
              <button
                type="button"
                className="topbar-icon-btn"
                aria-label="Settings"
                title="Settings"
                onClick={() => setSettingsOpen(true)}
              >
                <SlidersHorizontal size={15} aria-hidden="true" />
              </button>
            </div>
          )}
        </header>

        {/* Inline Error / Permission Banner */}
        {error && (
          <div className="vton-alert" role="alert">
            <span>{error.message}</span>
            <div className="vton-alert__actions">
              {error instanceof NeedsAccess && (
                <button
                  type="button"
                  className="vton-alert__action"
                  onClick={async () => {
                    const pending = error;
                    setError(undefined);
                    try {
                      const granted = await chrome.permissions.request({
                        origins: [pending.origin],
                      });
                      if (granted) {
                        await importPhoto(pending.url, accessModel);
                      } else {
                        setError(
                          Error(
                            "Permission not granted. Save the image and upload it instead.",
                          ),
                        );
                      }
                    } catch {
                      setError(
                        Error("Could not request permission for that site."),
                      );
                    }
                  }}
                >
                  Allow access
                </button>
              )}
              {error instanceof NeedsCredit && (
                <a
                  href={error.href}
                  target="_blank"
                  rel="noreferrer"
                  className="vton-alert__action"
                >
                  Add credit <ArrowUpRight size={12} aria-hidden="true" />
                </a>
              )}
              <button
                type="button"
                className="vton-alert__close"
                aria-label="Dismiss error"
                onClick={() => setError(undefined)}
              >
                <X size={13} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* Connect Keys Screen (first run or reconnect) */}
        {setup === "loading" ? null : connecting ? (
          <div className="vton-connect-wrap">
            <Suspense fallback={null}>
              <ConnectKeys
                skipLabel={
                  setup === "connect" ? "Look around first" : "Not now"
                }
                onConnected={() => {
                  void refreshKeys();
                  void smoothly("studio", () => setSetup("ready"));
                }}
                onSkip={() => {
                  saveSetupSkipped();
                  void smoothly("studio", () => setSetup("ready"));
                }}
              />
            </Suspense>
          </div>
        ) : (
          /* Calm Fixed Fitting Room */
          <div className="vton-studio">
            {!stylistOpen && stagingBar}

            {/* Layer 1 + 2: Hero Photo Stage */}
            <StageView
              model={model}
              result={stageResult}
              selected={selected}
              onDropItem={(id) => {
                const item = items.find((entry) => entry.id === id);
                if (!item) return;
                setDrawerOpen(false);
                toggleItem(item, true);
              }}
              onRemoveItem={(item) => toggleItem(item, false)}
              preview={preview}
              splitMode={splitMode}
              checking={checking}
              busy={busy}
              placementUi={placementUi}
              generations={generations}
              canUndo={canUndo}
              commentPhoto={commentPhoto}
              commentThread={commentThread}
              threads={threads}
              photoRef={photoRef}
              onPreviewChange={setPreview}
              onSplitModeChange={(next) => {
                if (next !== splitMode)
                  void smoothly("studio", () => setSplitMode(next));
              }}
              onUploadClick={() => modelInput.current?.click()}
              onClearModel={() => replaceModel("")}
              onDropModel={(input) => void importPhoto(input, true)}
              onCancelRender={cancelRender}
              onUndo={() => void handleUndo()}
              onOpenHistory={() => {
                setStylistInitialPrompt(
                  "Compare my recent try-on looks side by side",
                );
                setStylistOpen(true);
              }}
              onOpenCommentAtPhoto={() => openComment()}
              onReplyThread={(idx) => openComment(idx)}
              onSubmitComment={(comment) => void runPinComment(comment)}
              onCloseComment={() => {
                if (busy) cancelRender();
                void smoothly("studio", () => {
                  setCommentPhoto(undefined);
                  setCommentThread(undefined);
                }).then(() => editTrigger.current?.focus());
              }}
            />

            {/* Layer 1 + 2: Compact Clothes Rail (links to Physics WardrobeDrawer) */}
            <ClothesRail
              items={items}
              selected={selected}
              busy={busy || checking || !!commentPhoto}
              hasModel={Boolean(model)}
              onToggleItem={toggleItem}
              onInspectItem={(item) => {
                if (!busy) setInspected({ item });
              }}
              onExtractItem={(item) => {
                if (!busy) setInspected({ item, autoExtract: true });
              }}
              onUseAsModel={(item) => {
                if (!busy) void importPhoto(item.src, true);
              }}
              onRemoveItem={(item) => void removeItem(item)}
              onAddClick={() => itemInput.current?.click()}
              onOpenDrawer={() => setDrawerOpen(true)}
              onDropItem={(input) => void importPhoto(input, false)}
              onClearSelection={() => {
                setError(undefined);
                void smoothly("outfit", () => setSelected([]));
              }}
            />

            {/* Layer 1: Single Adaptive Primary Action Footer */}
            <footer className="vton-footer" hidden={!!commentPhoto}>
              {!model ? (
                <>
                  <Button
                    type="button"
                    className="vton-btn-primary"
                    disabled={checking || busy}
                    onClick={() => modelInput.current?.click()}
                  >
                    <ImagePlus size={15} aria-hidden="true" />
                    {checking ? "Checking photo…" : "Add your photo"}
                  </Button>
                  <p className="vton-footer__note">
                    <LockKeyhole size={12} aria-hidden="true" />
                    Your photo stays local until you try something on.
                  </p>
                </>
              ) : showResultCtas ? (
                <>
                  <div className="vton-footer__pair">
                    <Button
                      type="button"
                      className="vton-btn-primary"
                      disabled={busy}
                      onClick={() => downloadImage(result)}
                    >
                      <Download size={15} aria-hidden="true" /> Download
                    </Button>
                    <Button
                      ref={editTrigger}
                      type="button"
                      className="vton-btn-secondary"
                      disabled={busy}
                      onClick={() => openComment()}
                    >
                      <MessageSquarePlus size={15} aria-hidden="true" /> Edit a
                      detail
                    </Button>
                  </div>
                  <p className="vton-footer__note">
                    Drag an item onto your photo or click to select.
                  </p>
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    className="vton-btn-primary"
                    disabled={busy || checking || !selected.length}
                    data-agent-confirm="Sends your photo and selected clothes to Meta and fal.ai to render a try-on. Charges may apply."
                    onClick={() => void runTryOn()}
                  >
                    <Sparkles size={15} aria-hidden="true" />
                    {busy
                      ? "Rendering…"
                      : selected.length <= 1
                        ? "Try it on"
                        : `Try on ${selected.length} items`}
                  </Button>
                  <p className="vton-footer__note">
                    {selected.length || busy
                      ? "Sends your photo and clothes to Meta and fal.ai. Charges may apply."
                      : "Drag an item onto your photo or click to select."}
                  </p>
                </>
              )}
            </footer>
          </div>
        )}

        {/* Layer 3: Dismissible Ephemeral Generative UI Stylist Sheet */}
        {!connecting && stylistMounted && (
          <Suspense fallback={null}>
            <StylistSheet
              open={stylistOpen}
              stagingBar={stylistOpen && stagingBar}
              initialPrompt={stylistInitialPrompt}
              live={stylistLive}
              actions={stylistActions}
              onClearInitialPrompt={() => setStylistInitialPrompt(undefined)}
              onClose={() => setStylistOpen(false)}
            />
          </Suspense>
        )}
      </main>

      {/* Playful Physics Wardrobe Drawer (FolderFloat + matter-js) */}
      {drawerMounted && (
        <Suspense fallback={null}>
          <WardrobeDrawer
            open={drawerOpen}
            onOpenChange={setDrawerOpen}
            items={items}
            selected={selected}
            busy={busy || checking || !!commentPhoto}
            hasModel={Boolean(model)}
            onToggleItem={toggleItem}
            onInspectItem={(item) => {
              setDrawerOpen(false);
              setInspected({ item });
            }}
            onRemoveItem={(item) => void removeItem(item)}
            onAddFile={() => itemInput.current?.click()}
            onDropInput={(input) => void importPhoto(input, false)}
            onTrySelected={() => void runTryOn()}
          />
        </Suspense>
      )}

      {/* Settings Drawer (Appearance + Local API Keys) */}
      {settingsMounted && (
        <Suspense fallback={null}>
          <SettingsSheet
            open={settingsOpen}
            onOpenChange={setSettingsOpen}
            disabled={busy}
            theme={theme}
            onApplyTheme={handleApplyTheme}
            onOpenPaletteTool={() => {
              setStylistInitialPrompt("Open studio theme & palette preview");
              setStylistOpen(true);
            }}
          />
        </Suspense>
      )}

      {/* Enlarged Item Inspector (Extract Objects / Use as my photo) */}
      {inspected && (
        <Suspense fallback={null}>
          <Inspector
            key={`${inspected.item.id}-${inspected.autoExtract ? "extract" : "preview"}`}
            item={inspected.item}
            autoExtract={inspected.autoExtract}
            onClose={() => setInspected(undefined)}
            onSettings={() => {
              setInspected(undefined);
              setSettingsOpen(true);
            }}
            onUseAsModel={() => {
              revision.current++;
              replaceModel(inspected.item.src);
              toast.success("Photo updated from clothes");
            }}
            onSave={async (sources) => {
              await save(...sources);
              const next = await collection();
              void smoothly("clothes", () => setItems(next));
            }}
          />
        </Suspense>
      )}

      {celebration > 0 && (
        <Suspense fallback={null}>
          <PaperConfetti key={celebration} onFinish={finishCelebration} />
        </Suspense>
      )}
      <Toaster />
    </>
  );
}

createRoot(document.getElementById("root")!).render(<App />);

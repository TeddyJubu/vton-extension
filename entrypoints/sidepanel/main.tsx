import { Renderer } from "@openuidev/react-lang";
import { createAgent } from "@ui-sdk/react/agent";
import { createHistory, stageChanges } from "@ui-sdk/react/history";
import { observe } from "@ui-sdk/react/observe";
import { Toggle } from "@ui-sdk/react/toggle";
import {
  ArrowUp,
  ArrowUpRight,
  Check,
  Code2,
  Copy,
  Expand,
  History,
  ImagePlus,
  KeyRound,
  MessageSquarePlus,
  Moon,
  Plus,
  RefreshCw,
  Sparkles,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type MouseEvent,
} from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { Kbd } from "../../src/components/arc/kbd/kbd";
import { Button } from "../../src/components/ui/button";
import { HalftoneGlassSquircle } from "../../src/components/ui/image-generation-loader";
import { ThoughtLine } from "../../src/components/ui/thought-line";
import { Toaster, toast } from "../../src/components/ui/toaster";
import {
  composeWithMuseLLM,
  composeWorkspaceTurn,
  orderWorkspaceModules,
  serializeBlueprintToOpenUI,
  STARTER_SUGGESTIONS,
  type LiveStudioState,
  type ModuleKind,
  type WorkspaceBlueprint,
  type WorkspaceModule,
} from "../../src/composer";
import { plural } from "../../src/format";
import {
  collection,
  dropped,
  internal,
  listen,
  NeedsAccess,
  normalize,
  remove,
  save,
  saveSample,
  type Item,
} from "../../src/images";
import {
  atelierLibrary,
  AtelierRuntimeContext,
  placement,
  type AtelierRuntime,
} from "../../src/library";
import { findPerson } from "../../src/person";
import {
  containsKey,
  editComment,
  maxSceneItems,
  MissingKeys,
  NeedsCredit,
  readKey,
  render,
  type CommentTurn,
  type PhotoComment,
} from "../../src/render";
import {
  applyStudioTheme,
  DEFAULT_THEME,
  loadSavedTheme,
  saveTheme,
  type StudioThemeConfig,
} from "../../src/theme";
import logo from "../../src/logo.svg";
import { ApiSettings } from "./ApiSettings";
import { ConnectKeys } from "./ConnectKeys";
import { TryOnGuide } from "./TryOnGuide";
import {
  ApiKeysModule,
  AtelierBoardShell,
  BeforeAfterModule,
  ChoiceCardsModule,
  GuidanceNoteModule,
  OutfitExtractorModule,
  QuickPromptsModule,
  RecentEditsModule,
  SetupChecklistModule,
  StudioThemeBanner,
  StyleMetricsModule,
  StylingNotesModule,
  ThemeStudioModule,
  TryOnComposerModule,
} from "./AtelierModules";
import FolderFloat from "./FolderFloat";
import { outfitColor } from "./folderColor";
import { PaperConfetti } from "./PaperConfetti";
import "./style.css";
import UploadOrb from "./UploadOrb";

// Load heavy features on first use so the side panel opens immediately.
const Inspector = lazy(() =>
  import("./Inspector").then((module) => ({ default: module.Inspector })),
);
const CommentEditor = lazy(() =>
  import("./CommentEditor").then((module) => ({
    default: module.CommentEditor,
  })),
);
const CommentHistory = lazy(() =>
  import("./CommentEditor").then((module) => ({
    default: module.CommentHistory,
  })),
);

const agent = createAgent({
  allow: (step) => !step.confirm && step.action === "setPressed",
});
const history = createHistory(agent, {
  keys: ["pressed"],
  within: () => document.querySelector("#compare"),
});

const MAX_GENERATIONS = 6;
const COMPOSER_MAX_HEIGHT = 112;

const GUIDE_KEY = "atelier.guide";
/**
 * connect: first run, leads into the guide. reconnect: a render needed keys,
 * leads back to the studio.
 */
type Setup = "loading" | "connect" | "guide" | "reconnect" | "done";

// Losing this flag only repeats or skips the guide on the next open.
const saveGuide = (progress: "active" | "done") =>
  void chrome.storage.local.set({ [GUIDE_KEY]: progress }).catch(() => {});

async function initialSetup(): Promise<Setup> {
  const [fal, muse, stored] = await Promise.all([
    readKey("fal"),
    readKey("muse"),
    chrome.storage.local.get(GUIDE_KEY),
  ]);
  if (stored[GUIDE_KEY] === "done") return "done";
  if (!fal || !muse) {
    // Saved before any key is, so closing the panel mid-setup resumes it.
    saveGuide("active");
    return "connect";
  }
  return stored[GUIDE_KEY] === "active" ? "guide" : "done";
}

type Generation = { id: number; src: string; at: number };
type ChatTurn = {
  id: number;
  user: string;
  reply: string;
  steps: string[];
  at: number;
};

function ensureBlueprintModule(
  current: WorkspaceBlueprint | null,
  fallbackTitle: string,
  fallbackSubtitle: string,
  mod: WorkspaceModule,
): WorkspaceBlueprint {
  if (!current) {
    return {
      title: fallbackTitle,
      subtitle: fallbackSubtitle,
      modules: [mod],
    };
  }
  const exists = current.modules.some((m) => m.kind === mod.kind);
  if (exists) return current;
  return {
    ...current,
    modules: orderWorkspaceModules([...current.modules, mod]),
  };
}

function App() {
  // Generative UI workspace state
  const [blueprint, setBlueprint] = useState<WorkspaceBlueprint | null>(null);
  const [rawOpenUI, setRawOpenUI] = useState("");
  const [streamedOpenUI, setStreamedOpenUI] = useState("");
  const [composing, setComposing] = useState(false);
  const [composeSteps, setComposeSteps] = useState<string[]>([]);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [showCodeDrawer, setShowCodeDrawer] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [promptDraft, setPromptDraft] = useState("");
  const [hasMuseKey, setHasMuseKey] = useState(false);
  const [liveAiMode, setLiveAiMode] = useState(false);

  // Studio theme state (Light/Dark + Arc accents + custom hex + outfit adaptive)
  const [theme, setTheme] = useState<StudioThemeConfig>(DEFAULT_THEME);

  // First run: connect keys, then a three-step first try-on
  const [setup, setSetup] = useState<Setup>("loading");
  const [firstLook, setFirstLook] = useState(false);
  const guiding = setup === "guide";
  const onboarding = setup !== "done";
  const openStudio = useCallback(() => {
    saveGuide("done");
    setFirstLook(false);
    setSetup("done");
  }, []);
  useEffect(() => {
    initialSetup().then(setSetup, () => setSetup("connect"));
  }, []);

  // Core VTON studio state
  const [settings, setSettings] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [model, setModel] = useState("");
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState("");
  const [celebration, setCelebration] = useState(0);
  const finishCelebration = useCallback(() => setCelebration(0), []);
  const [preview, setPreview] = useState(false);
  const visiblePhoto = preview ? result : model;
  const [accent, setAccent] = useState<string>();
  const photoRef = useRef<HTMLImageElement>(null);
  const [commentPhoto, setCommentPhoto] = useState<HTMLImageElement>();
  const [threads, setThreads] = useState<CommentTurn[][]>([]);
  const [thread, setThread] = useState<number>();
  const [showComments, setShowComments] = useState(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<Error>();
  const [accessModel, setAccessModel] = useState(false);
  const [target, setTarget] = useState("");
  const [selected, setSelected] = useState<Item[]>([]);
  const charge = `Sends your photo and ${plural(selected.length, "item")} to Meta and fal.ai to make one image. They may charge your accounts, even if you cancel.`;
  const [inspected, setInspected] = useState<Item>();
  const [generations, setGenerations] = useState<Generation[]>([]);
  const [ui, setUi] = useState("");
  const [compared, setCompared] = useState(false);

  const controller = useRef<AbortController | null>(null);
  const composeController = useRef<AbortController | null>(null);
  const streamTimer = useRef<number | undefined>(undefined);
  const modelInput = useRef<HTMLInputElement>(null);
  const itemInput = useRef<HTMLInputElement>(null);
  const promptInput = useRef<HTMLTextAreaElement>(null);
  const scrollBody = useRef<HTMLDivElement>(null);
  const pendingClick = useRef<number | undefined>(undefined);
  const revision = useRef(0);
  const generationId = useRef(0);
  const turnId = useRef(0);

  const liveState: LiveStudioState = useMemo(
    () => ({
      hasModel: !!model,
      packetCount: items.length,
      selectedCount: selected.length,
      hasResult: !!result,
      generationsCount: generations.length,
      hasOutfitAccent: !!accent,
    }),
    [model, items.length, selected.length, result, generations.length, accent],
  );

  // Apply and persist theme changes smoothly
  const handleApplyTheme = useCallback((next: StudioThemeConfig) => {
    setTheme(next);
    applyStudioTheme(next);
    void saveTheme(next);
  }, []);

  useEffect(() => {
    applyStudioTheme(theme);
  }, [theme]);

  // Load saved theme & check Muse key availability on mount
  useEffect(() => {
    void loadSavedTheme().then((saved) => {
      setTheme(saved);
      applyStudioTheme(saved);
    });
    void readKey("muse")
      .then((key) => setHasMuseKey(!!key))
      .catch(() => {});
  }, []);

  // Re-check Muse key when settings panel toggles closed
  useEffect(() => {
    if (!settings) {
      void readKey("muse")
        .then((key) => {
          setHasMuseKey(!!key);
          if (!key) setLiveAiMode(false);
        })
        .catch(() => {});
    }
  }, [settings, setup]);

  // Global Cmd/Ctrl+K shortcut to focus the prompt bar
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        promptInput.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Auto-resize bottom prompt textarea
  useLayoutEffect(() => {
    const el = promptInput.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, COMPOSER_MAX_HEIGHT)}px`;
    el.style.overflowY =
      el.scrollHeight > COMPOSER_MAX_HEIGHT ? "auto" : "hidden";
  }, [promptDraft]);

  // Keep serialized OpenUI synced when live metrics/suggestions change without re-animating
  useEffect(() => {
    if (!blueprint || composing) return;
    // Skip overwriting custom LLM-authored OpenUI when rawOpenUI came from live AI
    if (liveAiMode && rawOpenUI) return;
    const synced = serializeBlueprintToOpenUI(blueprint, liveState);
    setRawOpenUI(synced);
    setStreamedOpenUI(synced);
  }, [blueprint, liveState, composing, liveAiMode, rawOpenUI]);

  const stopStream = useCallback(() => {
    if (streamTimer.current !== undefined) {
      window.clearTimeout(streamTimer.current);
      streamTimer.current = undefined;
    }
  }, []);

  /** Progressive top-down OpenUI Lang streaming into <Renderer />. */
  const streamProgram = useCallback(
    (program: string) => {
      stopStream();
      setRawOpenUI(program);
      if (!program) {
        setStreamedOpenUI("");
        setComposing(false);
        return;
      }
      const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
      const lines = program.split("\n");
      if (reduced || lines.length <= 2) {
        setStreamedOpenUI(program);
        setComposing(false);
        return;
      }
      setComposing(true);
      let cursor = 1;
      const tick = () => {
        setStreamedOpenUI(lines.slice(0, cursor).join("\n"));
        if (cursor >= lines.length) {
          streamTimer.current = undefined;
          setComposing(false);
          return;
        }
        cursor++;
        streamTimer.current = window.setTimeout(tick, 55);
      };
      tick();
    },
    [stopStream],
  );

  function celebrate() {
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
      setCelebration((value) => value + 1);
  }

  function cancelPendingClick() {
    if (pendingClick.current !== undefined) {
      window.clearTimeout(pendingClick.current);
      pendingClick.current = undefined;
    }
  }

  function cancel() {
    controller.current?.abort();
    controller.current = null;
    setSelected([]);
    setCommentPhoto(undefined);
    setUi("");
  }

  function inspect(item: Item) {
    cancelPendingClick();
    if (controller.current) return;
    setError(undefined);
    setInspected(item);
  }

  function thumbnailClick(event: MouseEvent<HTMLButtonElement>, item: Item) {
    if (event.detail === 0) {
      cancelPendingClick();
      choose(item);
      return;
    }
    if (event.detail > 1) {
      cancelPendingClick();
      return;
    }
    cancelPendingClick();
    pendingClick.current = window.setTimeout(() => {
      pendingClick.current = undefined;
      choose(item);
    }, 300);
  }

  function replace(src: string) {
    cancelPendingClick();
    cancel();
    setChecking(false);
    setError(undefined);
    setThreads([]);
    setShowComments(false);
    history.clear();
    setGenerations([]);
    setResult("");
    setPreview(false);
    if (!src) setAccent(undefined);
    setModel(src);
  }

  // Ensure a module is present when user performs a direct action (photo upload, right-click capture, item click, render)
  const ensureModuleVisible = useCallback(
    (
      mod: WorkspaceModule,
      fallbackTitle: string,
      fallbackSubtitle: string,
      assistantNote?: string,
    ) => {
      setBlueprint((current) => {
        const updated = ensureBlueprintModule(
          current,
          fallbackTitle,
          fallbackSubtitle,
          mod,
        );
        // If GuidanceNote was asking for model photo and we now have one, clear the intro note
        const cleaned =
          mod.kind === "ModelStage"
            ? {
                ...updated,
                subtitle: "Photo loaded · add your next module below",
                modules: updated.modules.filter(
                  (m) => m.kind !== "GuidanceNote",
                ),
              }
            : updated;
        const nextLive: LiveStudioState = {
          ...liveState,
          hasModel: liveState.hasModel || mod.kind === "ModelStage",
        };
        const program = serializeBlueprintToOpenUI(cleaned, nextLive);
        setRawOpenUI(program);
        setStreamedOpenUI(program);
        return cleaned;
      });
      if (assistantNote) {
        setTurns((prev) => [
          ...prev,
          {
            id: ++turnId.current,
            user:
              mod.kind === "ModelStage"
                ? "Uploaded full-body photo"
                : mod.kind === "PacketWardrobe"
                  ? "Saved item to My packet"
                  : "Updated workspace",
            reply: assistantNote,
            steps: [`Mounted ${mod.kind} via OpenUI`],
            at: Date.now(),
          },
        ]);
      }
    },
    [liveState],
  );

  const showTryOnControls = () =>
    ensureModuleVisible(
      {
        id: "tryOnComposer",
        kind: "TryOnComposer",
        heading: "Try-on staging",
      },
      "Virtual Try-On",
      "Confirm items to render your look",
    );

  async function importPhoto(
    input: File | string,
    isModel: boolean,
    store: (src: string) => Promise<void> = save,
  ) {
    cancelPendingClick();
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
        if (person === "none")
          throw Error(
            "No person found in that photo. Choose one that shows a person with a clear face.",
          );
        replace(src);
        // Changing the photo mid-guide keeps the chosen item.
        if (guiding) setSelected(selected);
        ensureModuleVisible(
          {
            id: "modelStage",
            kind: "ModelStage",
            heading: "Your model photo",
            hint: "Drop a replacement photo anytime.",
          },
          "Virtual Try-On",
          "Photo loaded · add your next module below",
          "Your full-body photo is loaded and verified on-device. Ready to add your Wardrobe Packet, Pin Comment editor, or paint the studio colors?",
        );
      } else {
        await store(src);
        const next = await collection();
        setItems(next);
        setOpen(true);
        const added = next.find((item) => item.src === src);
        if (guiding && added) {
          setSelected((current) =>
            current.length >= maxSceneItems ||
            current.some((item) => item.id === added.id)
              ? current
              : [...current, added],
          );
          showTryOnControls();
        }
        ensureModuleVisible(
          {
            id: "packetWardrobe",
            kind: "PacketWardrobe",
            heading: "My wardrobe packet",
            defaultOpen: true,
          },
          "Wardrobe Packet",
          "Collect clothes from anywhere on the web",
        );
        if (setup === "connect")
          toast.success("Saved for later", "Connect your accounts to try it on.");
        else if (!guiding) toast.success("Added to My packet");
      }
    } catch (e) {
      if (!isModel || version === revision.current) {
        if (isModel) setChecking(false);
        setAccessModel(isModel);
        setError(e as Error);
      }
    }
  }

  // Keep a stable ref to importPhoto for the chrome.storage.session listener
  const importPhotoRef = useRef(importPhoto);
  importPhotoRef.current = importPhoto;

  useEffect(() => {
    collection().then(setItems).catch(setError);
    const stop = observe((change) => {
      if (change.label === "Show edit" && change.source !== "agent")
        setCompared(true);
    });
    const unsubscribe = listen((url, isModel) => {
      void importPhotoRef.current(url, isModel);
    });
    return () => {
      cancelPendingClick();
      stopStream();
      composeController.current?.abort();
      controller.current?.abort();
      stop();
      unsubscribe();
    };
  }, [stopStream]);

  async function chooseSample() {
    try {
      const response = await fetch("/sample-dress.jpg");
      const blob = await response.blob();
      await importPhoto(new File([blob], "sample-dress.jpg", blob), false, saveSample);
    } catch {
      setError(Error("The sample dress didn’t load. Upload a picture instead."));
    }
  }

  function choose(item: Item) {
    cancelPendingClick();
    if (controller.current || inspected) return;
    if (checking)
      return setError(
        Error("Still checking your model photo. Try again in a moment."),
      );
    if (!model) return setError(Error("Add a model photo first."));
    if (commentPhoto)
      return setError(
        Error("Finish or cancel your comment before adding items."),
      );
    if (selected.some((entry) => entry.id === item.id)) return;
    if (selected.length >= maxSceneItems)
      return setError(
        Error(
          `One scene can include up to ${maxSceneItems} items. Remove one to add another.`,
        ),
      );
    setError(undefined);
    setSelected((current) => [...current, item]);
    showTryOnControls();
  }

  function restoreGeneration(index: number) {
    const generation = generations[index];
    if (!generation || controller.current) return;
    cancelPendingClick();
    setResult(generation.src);
    setPreview(true);
    setCompared(true);
    toast.info(
      "Restored that edit",
      "Compare it with the model or download it.",
    );
  }

  function deselect(id: string) {
    setSelected((current) => current.filter((entry) => entry.id !== id));
    setError(undefined);
  }

  function openComment(index?: number) {
    cancelPendingClick();
    const photo = photoRef.current;
    if (!photo?.naturalWidth)
      return setError(Error("Wait for the photo to load."));
    setError(undefined);
    setThread(index);
    setCommentPhoto(photo);
    setShowComments(true);
    ensureModuleVisible(
      {
        id: "commentStudio",
        kind: "CommentPinStudio",
        heading: "Edit by pin comment",
      },
      "Pin Comment Studio",
      "Click a spot on your photo to edit",
    );
  }

  function closeComments() {
    setCommentPhoto(undefined);
    setShowComments(false);
    setError(undefined);
  }

  async function generate(comment?: PhotoComment) {
    if ((!comment && !selected.length) || controller.current) return;
    setError(undefined);
    cancelPendingClick();
    const job = new AbortController();
    controller.current = job;
    const stale = () => job.signal.aborted || controller.current !== job;
    setUi('root = Placement("Analyze")');
    document
      .querySelector(".workspace")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
    try {
      const base = comment
        ? visiblePhoto
        : preview && result
          ? await normalize(result)
          : model;
      if (stale()) return;
      let image: string;
      if (comment) {
        const sent = Date.now();
        const index = thread ?? threads.length;
        const previous = threads[index] ?? [];
        const response = await editComment(base, comment, job.signal, previous);
        if (stale()) return;
        const updated = [...threads];
        updated[index] = [
          ...previous,
          { ...comment, sent, answered: Date.now(), reply: response.reply },
        ];
        setThreads(updated);
        setCommentPhoto(undefined);
        if (!response.image) return;
        image = response.image;
      } else {
        image = await render(
          base,
          selected.map((item) => item.src),
          (next) => {
            if (!stale()) setUi(next);
          },
          job.signal,
        );
      }
      if (stale()) return;
      // Ensure BeforeAfterStudio is mounted so the agent can stage the "Show edit" control.
      flushSync(() => {
        setModel(base);
        setResult(image);
        setPreview(false);
        setCompared(false);
        setCommentPhoto(undefined);
        setSelected([]);
        if (guiding) {
          // The guide shows the result itself; next open goes to the studio.
          setFirstLook(true);
          setPreview(true);
          setCompared(true);
          setTurns([]);
          saveGuide("done");
        }
        setBlueprint((current) => {
          const nextBp = ensureBlueprintModule(
            current,
            "Virtual Try-On",
            "Compare your rendered look",
            {
              id: "beforeAfter",
              kind: "BeforeAfterStudio",
              heading: "Before & After",
            },
          );
          const prog = serializeBlueprintToOpenUI(nextBp, {
            ...liveState,
            hasModel: true,
            hasResult: true,
            selectedCount: 0,
            generationsCount: generations.length + 1,
          });
          setRawOpenUI(prog);
          setStreamedOpenUI(prog);
          return nextBp;
        });
      });
      setGenerations((current) =>
        [
          ...current,
          { id: ++generationId.current, src: image, at: Date.now() },
        ].slice(-MAX_GENERATIONS),
      );
      if (!guiding)
        toast.success(
          comment ? "Edit applied" : "Scene rendered",
          comment ? undefined : "Compare before & after, undo, or download.",
        );
      history.clear();
      // The guide's slider already keeps the original next to the result.
      if (guiding) return;
      const control = agent.snapshot().find((c) => c.label === "Show edit");
      const staged = await stageChanges(agent, [
        { ref: control?.ref ?? "Show edit", key: "pressed", value: true },
      ]);
      if (stale()) return;
      if (!staged.applied.length)
        throw Error("Preview unavailable. Choose View edit to see the result.");
    } catch (e) {
      if (!stale()) {
        // A pin comment lives in the studio, so its alert opens Settings instead.
        if (e instanceof MissingKeys && !comment) setSetup("reconnect");
        else setError(e as Error);
      }
    } finally {
      if (controller.current === job) {
        controller.current = null;
        setUi("");
      }
    }
  }

  function drop(event: DragEvent, isModel: boolean) {
    event.preventDefault();
    event.stopPropagation();
    cancelPendingClick();
    setTarget("");
    const data = event.dataTransfer;
    if (data.types.includes(internal)) {
      const item = items.find((i) => i.id === data.getData(internal));
      if (item && isModel) choose(item);
    } else void importPhoto(dropped(data), isModel);
  }

  const handleSubmitPrompt = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      setPromptDraft("");
      setError(undefined);
      if (containsKey(trimmed)) {
        setSettings(true);
        setError(
          Error("That looked like an API key, so it wasn’t sent. Paste it above."),
        );
        return;
      }
      composeController.current?.abort();

      // Run deterministic OpenUI composer first
      const localResult = composeWorkspaceTurn(
        trimmed,
        blueprint,
        liveState,
        theme,
      );

      if (localResult.themeUpdate) {
        handleApplyTheme(localResult.themeUpdate);
      }

      if (localResult.reset) {
        stopStream();
        setBlueprint(null);
        setRawOpenUI("");
        setStreamedOpenUI("");
        setTurns([]);
        setShowHistory(false);
        setShowCodeDrawer(false);
        toast.info("Workspace reset", "Ready for a fresh build.");
        return;
      }

      // If user explicitly enabled Live Muse AI mode and has a key saved, ask Muse to author OpenUI Lang!
      if (liveAiMode && hasMuseKey) {
        const job = new AbortController();
        composeController.current = job;
        setComposing(true);
        setComposeSteps([
          "Sending fixed catalog spec to Muse",
          "Validating OpenUI Lang output",
        ]);
        try {
          const llmResult = await composeWithMuseLLM(
            trimmed,
            rawOpenUI,
            liveState,
            theme,
            job.signal,
          );
          if (job.signal.aborted) return;
          if (llmResult) {
            setComposeSteps([
              "Sent fixed catalog spec to Muse",
              "Validated OpenUI Lang against fixed schema",
              "Streaming components to Renderer",
            ]);
            setTurns((prev) => [
              ...prev,
              {
                id: ++turnId.current,
                user: trimmed,
                reply: llmResult.reply,
                steps: [
                  "Sent fixed catalog spec to Muse",
                  "Validated OpenUI Lang against fixed schema",
                ],
                at: Date.now(),
              },
            ]);
            streamProgram(llmResult.openui);
            return;
          }
        } catch {
          // Fall back seamlessly to local OpenUI composer
        } finally {
          if (composeController.current === job)
            composeController.current = null;
        }
      }

      // Open packet automatically when PacketWardrobe was just requested
      if (localResult.addedModules.includes("PacketWardrobe" as ModuleKind)) {
        setOpen(true);
      }

      setComposeSteps(localResult.steps);
      setBlueprint(localResult.blueprint);
      setTurns((prev) => [
        ...prev,
        {
          id: ++turnId.current,
          user: trimmed,
          reply: localResult.reply,
          steps: localResult.steps,
          at: Date.now(),
        },
      ]);
      streamProgram(localResult.openui);
    },
    [
      blueprint,
      liveState,
      theme,
      handleApplyTheme,
      stopStream,
      liveAiMode,
      hasMuseKey,
      rawOpenUI,
      streamProgram,
    ],
  );

  const handleResetWorkspace = useCallback(() => {
    stopStream();
    composeController.current?.abort();
    setBlueprint(null);
    setRawOpenUI("");
    setStreamedOpenUI("");
    setTurns([]);
    setShowHistory(false);
    setShowCodeDrawer(false);
    setComposing(false);
    setError(undefined);
  }, [stopStream]);

  // Handle OpenUI @Actions fired from inside <Renderer />
  const handleOpenUIAction = useCallback(
    (event: {
      type?: string;
      humanFriendlyMessage?: string;
      params?: Record<string, unknown>;
    }) => {
      if (event.type === "continue_conversation") {
        const nextPrompt =
          event.humanFriendlyMessage ||
          (typeof event.params?.context === "string"
            ? event.params.context
            : "");
        if (nextPrompt) void handleSubmitPrompt(nextPrompt);
      } else if (
        event.type === "SendPrompt" &&
        typeof event.params?.prompt === "string"
      ) {
        void handleSubmitPrompt(event.params.prompt);
      } else if (event.type === "ApplyTheme" && event.params) {
        const mode = event.params.mode === "dark" ? "dark" : "light";
        const accentParam =
          typeof event.params.accent === "string"
            ? (event.params.accent as StudioThemeConfig["accent"])
            : "neutral";
        handleApplyTheme({
          mode,
          accent: accentParam,
          customHex:
            typeof event.params.customHex === "string"
              ? event.params.customHex
              : undefined,
          label:
            typeof event.params.label === "string"
              ? event.params.label
              : undefined,
        });
      }
    },
    [handleSubmitPrompt, handleApplyTheme],
  );

  // Completed checklist step IDs derived from real session state
  const completedChecklistIds = useMemo(() => {
    const done: string[] = [];
    if (model) done.push("model");
    if (items.length > 0) done.push("packet");
    if (result || generations.length > 0) done.push("render");
    if (compared) done.push("compare");
    return done;
  }, [model, items.length, result, generations.length, compared]);

  // ---------------------------------------------------------------------------
  // OpenUI Fixed Component Runtime Implementations
  // ---------------------------------------------------------------------------
  const runtime: AtelierRuntime = {
    renderBoardShell: ({ title, subtitle, children }) => (
      <AtelierBoardShell
        title={title}
        subtitle={subtitle}
        moduleCount={blueprint?.modules.length ?? 1}
      >
        {children}
      </AtelierBoardShell>
    ),
    renderStudioThemeBanner: (props) => (
      <StudioThemeBanner
        {...props}
        currentTheme={theme}
        onApplyTheme={handleApplyTheme}
      />
    ),
    renderThemeStudio: ({ heading, showPicker }) => (
      <ThemeStudioModule
        heading={heading}
        showPicker={showPicker}
        theme={theme}
        hasOutfitAccent={!!accent}
        onApplyTheme={handleApplyTheme}
      />
    ),
    renderModelStage: ({ heading, hint, compact }) => (
      <section
        className={`atelier-module workspace${compact ? " workspace--compact" : ""}`}
        aria-label={heading ?? "Model stage"}
      >
        <div className="row">
          <h3>{heading ?? (model ? "Model" : "Your full-body photo")}</h3>
          {model && (
            <div className="row model-toolbar">
              <Toggle
                className="comment-toggle"
                aria-label="Comment on photo"
                title={
                  selected.length
                    ? "Render or cancel selected items first"
                    : "Comment on photo"
                }
                disabled={!!ui || !!selected.length}
                pressed={!!commentPhoto}
                onPressedChange={(active) =>
                  active ? openComment() : closeComments()
                }
              >
                <MessageSquarePlus aria-hidden="true" />
              </Toggle>
              <Button
                data-agent-hidden=""
                onClick={() => modelInput.current?.click()}
                disabled={!!controller.current || checking}
              >
                <RefreshCw aria-hidden="true" />{" "}
                {checking ? "Checking…" : "Replace"}
              </Button>
              <Button
                data-agent-hidden=""
                aria-label="Clear model"
                onClick={() => {
                  revision.current++;
                  replace("");
                }}
              >
                <X />
              </Button>
            </div>
          )}
        </div>
        <div
          className="canvas"
          data-over={target === "model"}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setTarget("model");
          }}
          onDrop={(e) => drop(e, true)}
        >
          {model && (
            <img
              className="glass-backdrop"
              src={visiblePhoto}
              alt=""
              draggable={false}
              data-agent-hidden=""
            />
          )}
          {model ? (
            <img
              key={visiblePhoto}
              ref={photoRef}
              className="photo"
              onLoad={({ currentTarget }) =>
                setAccent(outfitColor(currentTarget))
              }
              draggable={false}
              data-agent-hidden=""
              alt={preview ? "Edited scene" : "Model photo"}
              src={visiblePhoto}
            />
          ) : (
            <div className="empty">
              <Button
                className="drop-well"
                aria-label="Upload a model"
                onClick={() => {
                  cancelPendingClick();
                  modelInput.current?.click();
                }}
              >
                <UploadOrb />
                <span className="drop-title" aria-live="polite">
                  {checking ? "Checking the photo…" : "Drop a model here"}
                </span>
                <span className="drop-instruction">
                  {hint ?? "or click to upload your full-body photo"}
                </span>
              </Button>
            </div>
          )}
          {ui && (
            <div className="processing">
              <HalftoneGlassSquircle
                className="scene-loader"
                dotScale={19}
                interactive
              />
              {commentPhoto ? (
                <strong role="status">Applying your comment…</strong>
              ) : (
                <Renderer library={placement} response={ui} isStreaming />
              )}
              <Button onClick={cancel}>Cancel</Button>
            </div>
          )}
        </div>
      </section>
    ),
    renderPacketWardrobe: ({ heading }) => (
      <section
        className="atelier-module packet"
        data-open={open}
        data-over={target === "packet"}
        aria-label={heading ?? "My packet"}
      >
        <div className="row">
          <h3>
            {heading ?? "My packet"}{" "}
            <small aria-live="polite">{items.length}</small>
          </h3>
          <Button
            onClick={() => {
              cancelPendingClick();
              itemInput.current?.click();
            }}
          >
            <Plus />
            Add item
          </Button>
        </div>
        <FolderFloat open={open} onOpenChange={setOpen} items={items}>
          {!items.length && <p>Add or drop an image into My packet.</p>}
          {items.map((item, index) => (
            <div
              key={item.id}
              className="card"
              style={
                {
                  "--delay": Math.min(index, 5) * 45 + "ms",
                  "--tilt": Math.sin(index * 2.4 - 1) * 4 + "deg",
                } as CSSProperties
              }
            >
              <button
                draggable
                onDragStart={(e) => {
                  cancelPendingClick();
                  e.dataTransfer.setData(internal, item.id);
                  e.dataTransfer.effectAllowed = "copy";
                }}
                onDragEnd={() => {
                  cancelPendingClick();
                  setTarget("");
                }}
                aria-label={`Apply item ${index + 1}`}
                aria-pressed={selected.some((entry) => entry.id === item.id)}
                disabled={!!controller.current}
                onClick={(event) => thumbnailClick(event, item)}
                onDoubleClick={() => inspect(item)}
              >
                <img draggable={false} alt="" src={item.src} />
              </button>
              <button
                className="preview-item"
                aria-label={`Preview item ${index + 1}`}
                title={`Preview item ${index + 1}`}
                disabled={!!controller.current}
                onClick={() => inspect(item)}
              >
                <Expand aria-hidden="true" />
              </button>
              <button
                data-agent-hidden=""
                className="remove"
                aria-label={`Remove item ${index + 1}`}
                disabled={!!controller.current}
                onClick={() => {
                  cancelPendingClick();
                  remove(item.id)
                    .then(() => {
                      deselect(item.id);
                      return collection();
                    })
                    .then((next) => {
                      setItems(next);
                      toast({
                        title: "Removed from My packet",
                        actionLabel: "Undo",
                        onAction: () => {
                          void save(item.src).then(collection).then(setItems);
                        },
                      });
                    })
                    .catch(setError);
                }}
              >
                <X />
              </button>
            </div>
          ))}
        </FolderFloat>
        {open && items.length > 0 && (
          <p className="packet-hint">
            Click to stage · double-click or expand to inspect.
          </p>
        )}
      </section>
    ),
    renderTryOnComposer: ({ heading, note }) => (
      <TryOnComposerModule
        heading={heading}
        note={note}
        selected={selected}
        busy={!!ui}
        hasModel={!!model}
        packetCount={items.length}
        charge={charge}
        onDeselect={deselect}
        onCancel={cancel}
        onRender={() => void generate()}
        onOpenPacket={() => {
          setOpen(true);
          if (!blueprint?.modules.some((m) => m.kind === "PacketWardrobe")) {
            void handleSubmitPrompt("Add my Wardrobe Packet");
          }
        }}
        onUploadModel={() => modelInput.current?.click()}
      />
    ),
    renderBeforeAfter: ({ heading, orientation }) => (
      <BeforeAfterModule
        heading={heading}
        orientation={orientation}
        model={model}
        result={result}
        preview={preview}
        compared={compared}
        onPreviewChange={setPreview}
        onUndoAgent={async () => {
          await history.undoSource("agent");
        }}
        onDownload={celebrate}
      />
    ),
    renderCommentStudio: ({ heading }) => (
      <section
        className="atelier-module comment-editor"
        aria-label={heading ?? "Pin comment studio"}
      >
        <div className="row comment-heading">
          <h3>{heading ?? "Edit by pin comment"}</h3>
          {commentPhoto && (
            <Button
              aria-label="Cancel comment"
              disabled={!!ui}
              onClick={closeComments}
            >
              <X />
            </Button>
          )}
        </div>
        {!model ? (
          <p className="module-copy">
            Upload a model photo first, then place a pin anywhere on the photo
            to request a targeted edit.
          </p>
        ) : (
          <Suspense>
            {threads.length > 0 && (
              <CommentHistory
                threads={threads}
                onReply={openComment}
                busy={!!ui}
              />
            )}
            {commentPhoto ? (
              <CommentEditor
                key={thread ?? "new"}
                initial={
                  thread === undefined ? undefined : threads[thread]?.at(-1)
                }
                thread={thread}
                photo={commentPhoto}
                busy={!!ui}
                onSubmit={generate}
                onClose={closeComments}
              />
            ) : (
              <Button
                className="new-comment"
                disabled={!!ui || !!selected.length}
                onClick={() => openComment()}
              >
                <MessageSquarePlus aria-hidden="true" /> Place a pin on the
                photo…
              </Button>
            )}
          </Suspense>
        )}
      </section>
    ),
    renderOutfitExtractor: ({ heading }) => (
      <OutfitExtractorModule
        heading={heading}
        items={items}
        busy={!!controller.current}
        onInspect={inspect}
        onAddItem={() => itemInput.current?.click()}
      />
    ),
    renderRecentEdits: ({ heading }) => (
      <RecentEditsModule
        heading={heading}
        themeMode={theme.mode}
        generations={generations}
        maxGenerations={MAX_GENERATIONS}
        onRestore={restoreGeneration}
      />
    ),
    renderGuidanceNote: (props) => <GuidanceNoteModule {...props} />,
    renderSetupChecklist: ({ title, steps }) => (
      <SetupChecklistModule
        title={title}
        steps={steps}
        completedIds={completedChecklistIds}
        onPrompt={(p) => void handleSubmitPrompt(p)}
        onUploadModel={() => modelInput.current?.click()}
      />
    ),
    renderStyleMetrics: ({ items: metricItems }) => (
      <StyleMetricsModule items={metricItems} />
    ),
    renderQuickPrompts: ({ heading, suggestions, onSelect }) => (
      <QuickPromptsModule
        heading={heading}
        suggestions={suggestions}
        onSelect={onSelect}
      />
    ),
    renderChoiceCards: ({ heading, options, onSelect }) => (
      <ChoiceCardsModule
        heading={heading}
        options={options}
        onSelect={onSelect}
      />
    ),
    renderStylingNotes: ({ items: noteItems }) => (
      <StylingNotesModule items={noteItems} />
    ),
    renderApiKeysCard: ({ heading }) => (
      <ApiKeysModule heading={heading} disabled={!!controller.current} />
    ),
  };

  const hasWorkspace = !!streamedOpenUI;
  const connecting =
    setup === "loading" || setup === "connect" || setup === "reconnect";
  const dropsIntoPacket =
    !!model &&
    (guiding ||
      (hasWorkspace &&
        !!blueprint?.modules.some((m) => m.kind === "PacketWardrobe")));
  const latestTurn = turns.at(-1);
  const outfitAdaptiveActive = Boolean(theme.matchOutfit && model && accent);

  return (
    <>
      <main
        className="sidebar-shell"
        data-themed={outfitAdaptiveActive || undefined}
        data-over={(guiding && !!target) || undefined}
        style={
          {
            "--outfit": outfitAdaptiveActive ? accent : undefined,
          } as CSSProperties
        }
        onPointerDownCapture={(event) => {
          if (!(event.target as Element).closest(".card")) cancelPendingClick();
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setTarget(dropsIntoPacket ? "packet" : "model");
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null))
            setTarget("");
        }}
        onDrop={(e) => {
          if (connecting) e.preventDefault();
          else drop(e, !dropsIntoPacket);
        }}
      >
        {/* Compact Sidebar Header (inspired functionally by Ask AI panels) */}
        <header className="sidebar-header">
          <div className="sidebar-header__brand">
            <img
              className="sidebar-header__logo"
              src={logo}
              alt="VTON"
              draggable={false}
            />
            <h1>{onboarding ? "VTON Fitting Room" : "Ask Atelier"}</h1>
          </div>
          <div className="sidebar-header__actions">
            {hasWorkspace && !onboarding && (
              <Button
                className="header-icon-btn"
                aria-label="Inspect OpenUI code"
                aria-expanded={showCodeDrawer}
                title="Inspect OpenUI Lang"
                data-active={showCodeDrawer || undefined}
                onClick={() => setShowCodeDrawer((v) => !v)}
              >
                <Code2 aria-hidden="true" />
              </Button>
            )}
            <Button
              className="header-icon-btn"
              aria-label={`Switch to ${theme.mode === "dark" ? "light" : "dark"} mode`}
              title={`Switch to ${theme.mode === "dark" ? "light" : "dark"} mode`}
              onClick={() =>
                handleApplyTheme({
                  ...theme,
                  mode: theme.mode === "dark" ? "light" : "dark",
                })
              }
            >
              {theme.mode === "dark" ? (
                <Sun aria-hidden="true" />
              ) : (
                <Moon aria-hidden="true" />
              )}
            </Button>
            {!connecting && (
              <Button
                className="header-icon-btn"
                aria-label="Settings"
                aria-expanded={settings}
                title="Your API keys"
                data-active={settings || undefined}
                onClick={() => setSettings((v) => !v)}
              >
                <KeyRound aria-hidden="true" />
              </Button>
            )}
            {hasWorkspace && !onboarding && (
              <Button
                className="header-icon-btn"
                aria-label="Reset workspace"
                title="Start fresh"
                onClick={handleResetWorkspace}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            )}
          </div>
        </header>

        {/* Hidden file inputs for model & packet uploads */}
        <input
          hidden
          type="file"
          aria-label="Model file"
          accept="image/*"
          ref={modelInput}
          onChange={(e) => {
            if (e.target.files?.[0]) void importPhoto(e.target.files[0], true);
            e.target.value = "";
          }}
        />
        <input
          hidden
          type="file"
          aria-label="Item file"
          accept="image/*"
          multiple
          ref={itemInput}
          onChange={(e) => {
            Array.from(e.target.files ?? []).forEach((file) => {
              void importPhoto(file, false);
            });
            e.target.value = "";
          }}
        />

        {/* Optional Settings & Live OpenUI Code Inspector Drawers */}
        {settings && !connecting && (
          <div className="sidebar-drawer">
            <ApiSettings disabled={!!controller.current} />
          </div>
        )}

        {showCodeDrawer && rawOpenUI && !onboarding && (
          <section
            className="openui-inspector"
            aria-label="Live OpenUI Lang source"
          >
            <div className="openui-inspector__head">
              <span>
                <Sparkles aria-hidden="true" /> OpenUI Lang 1.0
              </span>
              <div className="openui-inspector__actions">
                <Button
                  className="ghost-icon-btn"
                  aria-label="Copy OpenUI code"
                  onClick={() => {
                    void navigator.clipboard.writeText(rawOpenUI).then(() => {
                      setCopiedCode(true);
                      window.setTimeout(() => setCopiedCode(false), 1600);
                    });
                  }}
                >
                  {copiedCode ? (
                    <Check aria-hidden="true" />
                  ) : (
                    <Copy aria-hidden="true" />
                  )}
                </Button>
                <Button
                  className="ghost-icon-btn"
                  aria-label="Close OpenUI inspector"
                  onClick={() => setShowCodeDrawer(false)}
                >
                  <X aria-hidden="true" />
                </Button>
              </div>
            </div>
            <pre className="openui-inspector__code">
              <code>{rawOpenUI}</code>
            </pre>
          </section>
        )}

        {/* Main Scrollable Sidebar Body */}
        <div ref={scrollBody} className="sidebar-body">
          {setup === "loading" ? null : connecting ? (
            <ConnectKeys
              skipLabel={setup === "connect" ? "Look around first" : "Not now"}
              onConnected={() => {
                if (setup === "reconnect") return openStudio();
                setSetup("guide");
              }}
              onSkip={openStudio}
            />
          ) : guiding ? (
            <TryOnGuide
              model={model}
              checking={checking}
              items={items}
              selected={selected}
              result={firstLook ? result : ""}
              ui={ui}
              charge={charge}
              onUploadPhoto={() => modelInput.current?.click()}
              onUploadItem={() => itemInput.current?.click()}
              onSample={() => void chooseSample()}
              onChoose={choose}
              onChangeItem={() => setSelected([])}
              onRender={() => void generate()}
              onCancel={() => {
                // Keep the item so trying again is one press.
                const kept = selected;
                cancel();
                setSelected(kept);
              }}
              onAnother={() => {
                // Start from the original photo, not the edited one.
                setPreview(false);
                setFirstLook(false);
              }}
              onDownload={celebrate}
              onSkip={openStudio}
            />
          ) : !hasWorkspace ? (
            /* Clean Initial Sidebar (No Preloaded App!) */
            <div className="empty-sidebar">
              <div className="empty-sidebar__intro">
                <h2 className="empty-sidebar__title">
                  Build your fitting room as you go
                </h2>
                <p className="empty-sidebar__copy">
                  Tell me what you want to do, drop a photo anywhere, or pick a
                  starting point below. Only the modules you need appear.
                </p>
              </div>

              <div className="empty-sidebar__bottom">
                <nav
                  className="starter-suggestions"
                  aria-label="Suggested prompts"
                >
                  {STARTER_SUGGESTIONS.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      className="starter-suggestion"
                      onClick={() => void handleSubmitPrompt(suggestion)}
                    >
                      <span>{suggestion}</span>
                      <ArrowUpRight aria-hidden="true" />
                    </button>
                  ))}
                </nav>

                <p className="shortcut-tip">
                  <span>Tip: Focus the prompt anytime with</span>
                  <Kbd keys="mod+k" size="sm" />
                </p>
              </div>
            </div>
          ) : (
            /* Live On-Demand OpenUI Workspace */
            <div className="active-workspace">
              {(composing || latestTurn) && (
                <section
                  className="assistant-pulse"
                  aria-label="Assistant response"
                >
                  {composing ? (
                    <ThoughtLine
                      label="Composing your studio…"
                      doneLabel="Composed"
                      steps={composeSteps}
                      working={composing}
                      fontSize={13}
                    />
                  ) : latestTurn ? (
                    <>
                      <div className="assistant-pulse__head">
                        <span className="assistant-pulse__you">
                          {latestTurn.user}
                        </span>
                        {turns.length > 1 && (
                          <button
                            type="button"
                            className="history-toggle"
                            aria-expanded={showHistory}
                            onClick={() => setShowHistory((v) => !v)}
                          >
                            <History aria-hidden="true" />
                            {turns.length}
                          </button>
                        )}
                      </div>
                      <p className="assistant-pulse__reply">
                        {latestTurn.reply}
                      </p>
                      {showHistory && turns.length > 1 && (
                        <ol className="turn-history">
                          {turns.slice(0, -1).map((t) => (
                            <li key={t.id}>
                              <strong>{t.user}</strong>
                              <span>{t.reply}</span>
                            </li>
                          ))}
                        </ol>
                      )}
                    </>
                  ) : null}
                </section>
              )}

              <AtelierRuntimeContext.Provider value={runtime}>
                <Renderer
                  library={atelierLibrary}
                  response={streamedOpenUI}
                  isStreaming={composing}
                  onAction={handleOpenUIAction}
                />
              </AtelierRuntimeContext.Provider>
            </div>
          )}

          {error && (
            <aside className="sidebar-alert" role="alert">
              <span>{error.message}</span>
              {error instanceof NeedsAccess && (
                <Button
                  onClick={async () => {
                    if (
                      await chrome.permissions.request({
                        origins: [error.origin],
                      })
                    )
                      void importPhoto(error.url, accessModel);
                    else
                      setError(
                        Error("Access declined. Upload a saved copy instead."),
                      );
                  }}
                >
                  Allow
                </Button>
              )}
              {error instanceof NeedsCredit && (
                <a
                  className="alert-link"
                  href={error.href}
                  target="_blank"
                  rel="noreferrer"
                >
                  Add credit
                </a>
              )}
              {/in Settings/.test(error.message) && !settings && (
                <Button
                  onClick={() => {
                    setError(undefined);
                    setSettings(true);
                  }}
                >
                  Open Settings
                </Button>
              )}
              <Button aria-label="Dismiss" onClick={() => setError(undefined)}>
                <X />
              </Button>
            </aside>
          )}
        </div>

        {/* Sticky Bottom Prompt Composer */}
        {!onboarding && (
        <footer className="sidebar-footer">
          <div
            className="composer-box"
            role="presentation"
            onClick={() => promptInput.current?.focus()}
          >
            <textarea
              ref={promptInput}
              rows={2}
              value={promptDraft}
              placeholder={
                hasWorkspace
                  ? "Add a module, paint a color, or ask what's next…"
                  : "Ask a question or describe your studio…"
              }
              aria-label="Ask Atelier"
              onChange={(e) => setPromptDraft(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key !== "Enter" ||
                  e.shiftKey ||
                  e.nativeEvent.isComposing
                )
                  return;
                e.preventDefault();
                void handleSubmitPrompt(promptDraft);
              }}
            />
            <div className="composer-box__bar">
              <div className="composer-box__tools">
                <button
                  type="button"
                  className="composer-tool-btn"
                  aria-label="Attach full-body photo"
                  title="Upload full-body photo"
                  onClick={(e) => {
                    e.stopPropagation();
                    modelInput.current?.click();
                  }}
                >
                  <ImagePlus aria-hidden="true" />
                </button>
                {hasMuseKey && (
                  <button
                    type="button"
                    className="ai-mode-pill"
                    aria-pressed={liveAiMode}
                    title="Use Meta Muse LLM to write OpenUI Lang directly"
                    onClick={(e) => {
                      e.stopPropagation();
                      setLiveAiMode((v) => !v);
                    }}
                  >
                    <Sparkles aria-hidden="true" />
                    {liveAiMode ? "Muse LLM" : "Instant"}
                  </button>
                )}
              </div>
              <button
                type="button"
                className="composer-send-btn"
                disabled={!promptDraft.trim() || composing}
                aria-label="Send prompt"
                onClick={(e) => {
                  e.stopPropagation();
                  void handleSubmitPrompt(promptDraft);
                }}
              >
                <ArrowUp aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="powered-bar">
            <span>
              Powered by <strong>OpenUI</strong>
            </span>
            <button
              type="button"
              className="palette-chip-btn"
              onClick={() => void handleSubmitPrompt("Open color & theme painter")}
            >
              <span className="palette-chip-btn__dot" aria-hidden="true" />
              {theme.label ?? theme.accent}
            </button>
          </div>
        </footer>
        )}
      </main>

      {celebration > 0 && (
        <PaperConfetti key={celebration} onFinish={finishCelebration} />
      )}
      <Toaster />
      {inspected && (
        <Suspense>
          <Inspector
            key={inspected.id}
            item={inspected}
            onClose={() => setInspected(undefined)}
            onSettings={() => {
              setInspected(undefined);
              setSettings(true);
            }}
            onUseAsModel={() => {
              revision.current++;
              replace(inspected.src);
              setInspected(undefined);
              ensureModuleVisible(
                {
                  id: "modelStage",
                  kind: "ModelStage",
                  heading: "Your model photo",
                },
                "Virtual Try-On",
                "Model updated from packet",
              );
              toast.success("Model added");
            }}
            onSave={async (sources) => {
              await save(...sources);
              setItems(await collection());
              setOpen(true);
            }}
          />
        </Suspense>
      )}
    </>
  );
}

createRoot(document.getElementById("root")!).render(<App />);

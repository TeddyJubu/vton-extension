import { Renderer } from "@openuidev/react-lang";
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import {
  ArrowLeft,
  ArrowUp,
  ChevronRight,
  Code2,
  Columns2,
  GalleryHorizontal,
  LoaderCircle,
  Palette,
  Ruler,
  Scissors,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { StylistIcon } from "../../src/components/ui/stylist-icon";
import {
  stylistLibrary,
  StylistRuntimeContext,
} from "../../src/library";
import { containsKey } from "../../src/render";
import {
  buildStylistChips,
  composeStylistTool,
  composeStylistWithMuse,
} from "../../src/stylist-composer";
import type {
  StylistActions,
  StylistLiveContext,
  StylistRuntime,
} from "../../src/stylist-types";
import type { AccentPreset, StudioThemeConfig } from "../../src/theme";
import { FitCritiqueTool } from "./tools/FitCritiqueTool";
import { LookCompareStripTool } from "./tools/LookCompareStripTool";
import { OutfitCompareTool } from "./tools/OutfitCompareTool";
import { PalettePreviewTool } from "./tools/PalettePreviewTool";
import { SheetPieceExtractorTool } from "./tools/SheetPieceExtractorTool";
import { StylingRecipeTool } from "./tools/StylingRecipeTool";

const toolIcons = {
  FitCritique: Ruler,
  LookCompareStrip: GalleryHorizontal,
  OutfitCompare: Columns2,
  PalettePreview: Palette,
  SheetPieceExtractor: Scissors,
  StylingRecipe: SlidersHorizontal,
};

export function StylistSheet({
  open,
  stagingBar,
  initialPrompt,
  live,
  actions,
  onClearInitialPrompt,
  onClose,
}: {
  open: boolean;
  stagingBar: ReactNode;
  initialPrompt?: string;
  live: StylistLiveContext;
  actions: StylistActions;
  onClearInitialPrompt: () => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [activePrompt, setActivePrompt] = useState("");
  const [rawOpenUI, setRawOpenUI] = useState("");
  const [streamedOpenUI, setStreamedOpenUI] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [enhancing, setEnhancing] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [warning, setWarning] = useState("");

  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const streamTimer = useRef<number | undefined>(undefined);
  const llmAbort = useRef<AbortController | null>(null);
  const liveRef = useRef(live);
  liveRef.current = live;

  const stopStream = useCallback(() => {
    if (streamTimer.current !== undefined) {
      window.clearTimeout(streamTimer.current);
      streamTimer.current = undefined;
    }
    setStreaming(false);
  }, []);

  const streamProgram = useCallback(
    (program: string) => {
      stopStream();
      setRawOpenUI(program);
      if (!program) {
        setStreamedOpenUI("");
        return;
      }
      const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
      const lines = program.split("\n");
      if (reduced || lines.length <= 1) {
        setStreamedOpenUI(program);
        return;
      }
      setStreaming(true);
      let cursor = 1;
      const tick = () => {
        setStreamedOpenUI(lines.slice(0, cursor).join("\n"));
        if (cursor >= lines.length) {
          streamTimer.current = undefined;
          setStreaming(false);
          return;
        }
        cursor++;
        streamTimer.current = window.setTimeout(tick, 45);
      };
      tick();
    },
    [stopStream],
  );

  const submitPrompt = useCallback(
    (text: string) => {
      const clean = text.trim();
      if (!clean) return;
      if (containsKey(clean)) {
        setDraft("");
        setWarning("That looks like an API key — it wasn’t sent. Paste keys in Settings.");
        return;
      }
      setWarning("");
      setDraft("");
      setActivePrompt(clean);
      scrollRef.current?.scrollTo(0, 0);
      llmAbort.current?.abort();

      // 1. Instant deterministic OpenUI tool stream (< 50ms)
      const currentLive = liveRef.current;
      const immediate = composeStylistTool(clean, currentLive);
      streamProgram(immediate.openui);

      // 2. If Meta key is connected and prompt is open-ended, refine via Muse Ember
      if (
        currentLive.hasKeys.muse &&
        clean.length > 24 &&
        immediate.tool !== "PalettePreview" &&
        immediate.tool !== "LookCompareStrip" &&
        immediate.tool !== "SheetPieceExtractor"
      ) {
        const job = new AbortController();
        llmAbort.current = job;
        setEnhancing(true);
        void composeStylistWithMuse(clean, currentLive, job.signal)
          .then((refined) => {
            if (job.signal.aborted) return;
            if (refined.usedLiveLlm && refined.openui !== immediate.openui) {
              streamProgram(refined.openui);
            }
          })
          .finally(() => {
            if (llmAbort.current === job) {
              llmAbort.current = null;
              setEnhancing(false);
            }
          });
      }
    },
    [streamProgram],
  );

  // Trigger an initial prompt if the sheet was summoned for a specific tool (e.g. "3 looks" or Settings palette).
  useEffect(() => {
    if (!open) return;
    if (initialPrompt) {
      submitPrompt(initialPrompt);
      onClearInitialPrompt();
    }
  }, [open, initialPrompt, submitPrompt, onClearInitialPrompt]);

  // Cancel work immediately, even while the sheet is animating out.
  useEffect(() => {
    if (!open) {
      stopStream();
      llmAbort.current?.abort();
      setEnhancing(false);
    }
  }, [open, stopStream]);

  useEffect(
    () => () => {
      stopStream();
      llmAbort.current?.abort();
    },
    [stopStream],
  );

  const chips = useMemo(() => buildStylistChips(live), [live]);

  const sheetActions = useMemo<StylistActions>(
    () => ({
      ...actions,
      runPrompt: submitPrompt,
      closeSheet: onClose,
    }),
    [actions, submitPrompt, onClose],
  );

  const runtime = useMemo<StylistRuntime>(
    () => ({
      live,
      actions: sheetActions,
      renderFrame: ({ toolTitle, badge, followUpChips, children }) => (
        <div className="genui-frame">
          <div className="genui-frame__meta">
            <span className="genui-frame__title">{toolTitle}</span>
            {badge && badge !== "OpenUI" && <span className="genui-frame__badge">{badge}</span>}
            {enhancing && (
              <span className="genui-frame__sync" role="status">
                <LoaderCircle size={11} className="spin" aria-hidden="true" />
                Refining
              </span>
            )}
          </div>
          <div className="genui-frame__body">{children}</div>
          {followUpChips && followUpChips.length > 0 && (
            <div className="genui-frame__followups">
              {followUpChips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  className="stylist-mini-chip"
                  onClick={() => submitPrompt(chip)}
                >
                  {chip}
                </button>
              ))}
            </div>
          )}
        </div>
      ),
      renderFitCritique: (props) => (
        <FitCritiqueTool props={props} live={live} actions={sheetActions} />
      ),
      renderOutfitCompare: (props) => (
        <OutfitCompareTool props={props} live={live} actions={sheetActions} />
      ),
      renderStylingRecipe: (props) => (
        <StylingRecipeTool props={props} live={live} actions={sheetActions} />
      ),
      renderSheetPieceExtractor: (props) => (
        <SheetPieceExtractorTool
          props={props}
          live={live}
          actions={sheetActions}
        />
      ),
      renderLookCompareStrip: (props) => (
        <LookCompareStripTool
          props={props}
          live={live}
          actions={sheetActions}
        />
      ),
      renderPalettePreview: (props) => (
        <PalettePreviewTool props={props} live={live} actions={sheetActions} />
      ),
    }),
    [live, sheetActions, enhancing, submitPrompt],
  );

  const handleOpenUIAction = useCallback(
    (event: {
      type?: string;
      humanFriendlyMessage?: string;
      params?: Record<string, unknown>;
    }) => {
      if (
        event.type === "SendPrompt" &&
        typeof event.params?.prompt === "string"
      ) {
        submitPrompt(event.params.prompt);
      } else if (
        event.type === "continue_conversation" &&
        event.humanFriendlyMessage
      ) {
        submitPrompt(event.humanFriendlyMessage);
      } else if (event.type === "ApplyTheme" && event.params) {
        const next: StudioThemeConfig = {
          mode: event.params.mode === "dark" ? "dark" : "light",
          accent: (typeof event.params.accent === "string"
            ? event.params.accent
            : "neutral") as AccentPreset,
          customHex:
            typeof event.params.customHex === "string"
              ? event.params.customHex
              : undefined,
          label:
            typeof event.params.label === "string"
              ? event.params.label
              : undefined,
        };
        actions.applyTheme(next);
      } else if (
        event.type === "StageLook" &&
        Array.isArray(event.params?.itemIndices)
      ) {
        const ids = (event.params.itemIndices as unknown[])
          .filter((n): n is number => typeof n === "number")
          .map((idx) => live.items[idx]?.id)
          .filter((id): id is string => Boolean(id));
        if (ids.length) {
          void actions.stageItemSelection(
            ids,
            typeof event.params.note === "string"
              ? event.params.note
              : "Stylist staged items",
          );
        }
      }
    },
    [actions, live.items, submitPrompt],
  );

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    submitPrompt(draft);
  }

  return (
    <Dialog
      open={open}
      modal="trap-focus"
      closeOnOutsidePress
      onOpenChange={(next) => { if (!next) onClose(); }}
      onOpenChangeComplete={(next) => {
        if (next) return;
        // Do not replay a dismissed tool or its provider requests on reopen.
        setStreamedOpenUI("");
        setRawOpenUI("");
        setActivePrompt("");
        setShowCode(false);
        setWarning("");
      }}
    >
      <DialogBackdrop className="stylist-scrim" />
      <DialogContent
        inline
        className="stylist-sheet"
        initialFocus={() => inputRef.current}
        aria-label="Stylist tools"
      >
        <div className="sheet-grab" aria-hidden="true" />
        <div className="stylist-sheet__head">
          <div className="stylist-sheet__title">
            {streamedOpenUI ? (
              <button
                type="button"
                className="stylist-back-btn"
                onClick={() => {
                  stopStream();
                  llmAbort.current?.abort();
                  setStreamedOpenUI("");
                  setRawOpenUI("");
                  setActivePrompt("");
                  setShowCode(false);
                  inputRef.current?.focus();
                }}
                aria-label="Back to Stylist tools"
              >
                <ArrowLeft size={14} aria-hidden="true" />
              </button>
            ) : (
              <StylistIcon size={16} />
            )}
            <DialogTitle>Stylist</DialogTitle>
            {live.recentChanges.length > 0 && !streamedOpenUI && (
              <span className="stylist-sync-pill">Synced</span>
            )}
          </div>
          <div className="stylist-sheet__head-actions">
            {rawOpenUI && (
              <button
                type="button"
                className="stylist-icon-btn"
                aria-label={showCode ? "Hide OpenUI code" : "Show OpenUI code"}
                aria-pressed={showCode}
                onClick={() => setShowCode((v) => !v)}
                title="Inspect OpenUI Lang"
              >
                <Code2 size={14} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              className="stylist-esc-btn"
              onClick={onClose}
              aria-label="Close Stylist"
            >
              <X size={13} aria-hidden="true" />
              <span>Esc</span>
            </button>
          </div>
        </div>

        {stagingBar}
        <div className="stylist-sheet__scroll" ref={scrollRef}>
          {!streamedOpenUI ? (
            <div className="stylist-home">
              <p className="stylist-home__copy">
                Choose a tool or ask about your look.
              </p>
              <div className="stylist-chip-grid">
                {chips.map((chip) => {
                  const Icon = toolIcons[chip.tool];
                  return (
                  <button
                    key={chip.tool}
                    type="button"
                    className="stylist-intent-chip"
                    onClick={() => submitPrompt(chip.prompt)}
                  >
                    <Icon aria-hidden="true" />
                    <span>{chip.label}</span>
                    <ChevronRight aria-hidden="true" />
                  </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="stylist-active" key={activePrompt}>
              {showCode && activePrompt && (
                <p className="stylist-query-pill">“{activePrompt}”</p>
              )}
              {showCode && (
                <pre className="stylist-code-peek" aria-label="OpenUI Lang source">
                  {rawOpenUI}
                </pre>
              )}
              <StylistRuntimeContext.Provider value={runtime}>
                <Renderer
                  library={stylistLibrary}
                  response={streamedOpenUI}
                  isStreaming={streaming}
                  onAction={handleOpenUIAction}
                />
              </StylistRuntimeContext.Provider>
            </div>
          )}
        </div>

        {warning && (
          <p className="stylist-warning" role="alert">
            {warning}
          </p>
        )}

        <form className="stylist-cmd" onSubmit={onSubmit}>
          <input
            ref={inputRef}
            type="text"
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              if (warning) setWarning("");
            }}
            aria-label="Ask Stylist"
            placeholder="Ask about fit, styling or color…"
          />
          <button
            type="submit"
            className="stylist-cmd__send"
            aria-label="Send to Stylist"
            disabled={!draft.trim()}
          >
            <ArrowUp size={14} aria-hidden="true" />
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

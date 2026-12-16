import { Renderer } from "@openuidev/react-lang";
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import {
  ArrowLeft,
  ArrowUp,
  ChevronRight,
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
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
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
import { smoothHeight } from "../../src/smooth";
import {
  buildStylistChips,
  composeStylistTool,
  composeStylistWithMuse,
  toolTitles,
} from "../../src/stylist-composer";
import type {
  StylistActions,
  StylistLiveContext,
  StylistRuntime,
  StylistToolKind,
} from "../../src/stylist-types";
import type { AccentPreset, StudioThemeConfig } from "../../src/theme";
import { FitCritiqueTool } from "./tools/FitCritiqueTool";
import { OutfitCompareTool } from "./tools/OutfitCompareTool";
import { StylingRecipeTool } from "./tools/StylingRecipeTool";

// Heavier tools (ImageCompare pulls in motion) load only when the model emits them.
const LookCompareStripTool = lazy(() =>
  import("./tools/LookCompareStripTool").then((m) => ({
    default: m.LookCompareStripTool,
  })),
);
const PalettePreviewTool = lazy(() =>
  import("./tools/PalettePreviewTool").then((m) => ({
    default: m.PalettePreviewTool,
  })),
);
const SheetPieceExtractorTool = lazy(() =>
  import("./tools/SheetPieceExtractorTool").then((m) => ({
    default: m.SheetPieceExtractorTool,
  })),
);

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
  const [turn, setTurn] = useState<{
    prompt: string;
    tool: StylistToolKind;
    openui: string;
  }>();
  const [enhancing, setEnhancing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [warning, setWarning] = useState("");

  const inputRef = useRef<HTMLInputElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const origin = useRef<StylistToolKind | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const llmAbort = useRef<AbortController | null>(null);
  const liveRef = useRef(live);
  liveRef.current = live;

  const submitPrompt = useCallback(
    (text: string, shortcut?: StylistToolKind) => {
      const clean = text.trim();
      if (!clean) return;
      if (containsKey(clean)) {
        setDraft("");
        setWarning("That looks like an API key — it wasn’t sent. Paste keys in Settings.");
        return;
      }
      setWarning("");
      setDraft("");
      setAsking(false);
      scrollRef.current?.scrollTo(0, 0);
      llmAbort.current?.abort();
      setEnhancing(false);

      // Local programs are complete. Mount the frame and tool in one layout pass.
      const currentLive = liveRef.current;
      const immediate = composeStylistTool(clean, currentLive, shortcut);
      setTurn({ prompt: clean, ...immediate });

      // Shortcuts have a fixed layout. Fit and clothing tools analyze photos themselves.
      if (
        !shortcut &&
        currentLive.hasKeys.muse &&
        clean.length > 24 &&
        immediate.tool === "StylingRecipe"
      ) {
        const job = new AbortController();
        llmAbort.current = job;
        setEnhancing(true);
        void composeStylistWithMuse(clean, currentLive, job.signal)
          .then((refined) => {
            if (job.signal.aborted) return;
            if (refined.usedLiveLlm && refined.openui !== immediate.openui) {
              setTurn({ prompt: clean, ...refined });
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
    [],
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
      llmAbort.current?.abort();
      setEnhancing(false);
    }
    return () => llmAbort.current?.abort();
  }, [open]);


  const chips = useMemo(() => buildStylistChips(live), [live]);

  useLayoutEffect(() => {
    if (!open) return;
    if (turn) {
      (asking ? inputRef.current : backRef.current)?.focus();
    } else {
      const trigger = scrollRef.current?.querySelector<HTMLButtonElement>(
        `[data-tool="${origin.current}"]`,
      );
      (trigger ?? inputRef.current)?.focus();
    }
  }, [open, turn?.prompt, asking]);

  function goBack() {
    llmAbort.current?.abort();
    setTurn(undefined);
    setAsking(false);
    setWarning("");
  }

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
      renderFrame: ({ followUpChips, children }) => (
        <div className="genui-frame">
          {asking && followUpChips && followUpChips.length > 0 && (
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
          <div
            className="genui-frame__body"
            onPointerDownCapture={() => llmAbort.current?.abort()}
            onKeyDownCapture={() => llmAbort.current?.abort()}
          >
            {children}
          </div>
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
        <Suspense fallback={<span className="tool-pending" />}>
          <SheetPieceExtractorTool
            props={props}
            live={live}
            actions={sheetActions}
          />
        </Suspense>
      ),
      renderLookCompareStrip: (props) => (
        <Suspense fallback={<span className="tool-pending" />}>
          <LookCompareStripTool
            props={props}
            live={live}
            actions={sheetActions}
          />
        </Suspense>
      ),
      renderPalettePreview: (props) => (
        <Suspense fallback={<span className="tool-pending" />}>
          <PalettePreviewTool
            props={props}
            live={live}
            actions={sheetActions}
          />
        </Suspense>
      ),
    }),
    [live, sheetActions, asking, submitPrompt],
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

  const question = (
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
  );

  return (
    <Dialog
      open={open}
      modal="trap-focus"
      closeOnOutsidePress
      onOpenChange={(next) => { if (!next) onClose(); }}
      onOpenChangeComplete={(next) => {
        if (next) return;
        // Do not replay a dismissed tool or its provider requests on reopen.
        setTurn(undefined);
        origin.current = null;
        setAsking(false);
        setWarning("");
      }}
    >
      <DialogBackdrop className="stylist-scrim" />
      <DialogContent
        inline
        ref={smoothHeight}
        className="stylist-sheet"
        initialFocus={() => backRef.current ?? inputRef.current}
        aria-label={turn ? toolTitles[turn.tool] : "Stylist tools"}
      >
        <div className="sheet-grab" aria-hidden="true" />
        <div className="stylist-sheet__head">
          <div className="stylist-sheet__title">
            {turn ? (
              <button
                ref={backRef}
                type="button"
                className="stylist-back-btn"
                onClick={goBack}
                aria-label="Back to Stylist tools"
              >
                <ArrowLeft size={14} aria-hidden="true" />
              </button>
            ) : (
              <StylistIcon size={16} />
            )}
            <DialogTitle>{turn ? toolTitles[turn.tool] : "Stylist"}</DialogTitle>
            {enhancing && (
              <span role="status" aria-label="Updating styling options">
                <LoaderCircle size={14} className="spin" aria-hidden="true" />
              </span>
            )}
          </div>
          <div className="stylist-sheet__head-actions">
            {turn && (
              <button
                type="button"
                className="stylist-ask-btn"
                aria-label={asking ? "Hide question" : "Ask a question"}
                aria-expanded={asking}
                onClick={() => {
                  setWarning("");
                  setAsking(!asking);
                  scrollRef.current?.scrollTo(0, 0);
                }}
              >
                {asking ? "Hide" : "Ask"}
              </button>
            )}
            <button
              type="button"
              className="sheet-close-btn"
              onClick={onClose}
              aria-label="Close Stylist"
              title="Close (Esc)"
            >
              <X aria-hidden="true" />
            </button>
          </div>
        </div>

        {stagingBar}
        {asking && question}
        {asking && warning && <p className="stylist-warning" role="alert">{warning}</p>}
        <div className="stylist-sheet__scroll" ref={scrollRef}>
          {!turn ? (
            <div className="stylist-home">
              <div className="stylist-chip-grid">
                {chips.map((chip) => {
                  const Icon = toolIcons[chip.tool];
                  return (
                  <button
                    key={chip.tool}
                    data-tool={chip.tool}
                    type="button"
                    className="stylist-intent-chip"
                    onClick={() => {
                      origin.current = chip.tool;
                      submitPrompt(chip.prompt, chip.tool);
                    }}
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
            <div className="stylist-active" key={turn.prompt}>
              <StylistRuntimeContext.Provider value={runtime}>
                <Renderer
                  library={stylistLibrary}
                  response={turn.openui}
                  isStreaming={false}
                  onAction={handleOpenUIAction}
                />
              </StylistRuntimeContext.Provider>
              {asking && (
                <details>
                  <summary className="stylist-disclosure">OpenUI source</summary>
                  <pre className="stylist-code-peek" aria-label="OpenUI Lang source">
                    {turn.prompt}{"\n\n"}{turn.openui}
                  </pre>
                </details>
              )}
            </div>
          )}
        </div>

        {!turn && warning && (
          <p className="stylist-warning" role="alert">
            {warning}
          </p>
        )}

        {!turn && question}
      </DialogContent>
    </Dialog>
  );
}

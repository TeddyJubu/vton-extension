import { createAgent } from "@ui-sdk/react/agent";
import {
  createHistory,
  describeEntry,
  stageChanges,
} from "@ui-sdk/react/history";
import { elementOf, observe, withSource } from "@ui-sdk/react/observe";
import type { ObservedDelta } from "./stylist-types";

/**
 * Single module-scope UI-SDK Agent Bridge for the VTON Fitting Room.
 *
 * Enforces confirmation safety: any control marked with `data-agent-confirm`
 * is explicitly denied automatic execution (`step.confirm` is checked first).
 * Only reversible UI state changes (toggles, selection chips, compare mode)
 * are allowed without human click.
 */
export const studioAgent = createAgent({
  allow: (step) => {
    // Non-negotiable invariant: never auto-approve data-agent-confirm controls.
    if (step.confirm) return false;
    return (
      step.action === "setPressed" ||
      step.action === "setValue" ||
      step.action === "setChecked"
    );
  },
});

/**
 * Records interactive UI-SDK control changes across the studio so users can
 * selectively roll back only AI-staged changes via `undoSource("agent")`.
 */
export const studioHistory = createHistory(studioAgent, {
  keys: ["pressed", "value", "checked"],
  within: () => document.querySelector("#studio-root"),
});

export interface ActiveStagedHandle {
  label: string;
  appliedCount: number;
  refs: string[];
  keep: () => void;
  revert: () => Promise<void>;
}

const observedBuffer: ObservedDelta[] = [];
const MAX_OBSERVED = 20;
const stageListeners = new Set<(active: ActiveStagedHandle | null) => void>();
let activeStaged: ActiveStagedHandle | null = null;
let stopObserveFn: (() => void) | null = null;

function notifyStageListeners() {
  for (const listener of stageListeners) {
    listener(activeStaged);
  }
}

function setStagedAttributes(refs: string[], active: boolean) {
  for (const ref of refs) {
    try {
      const el = elementOf(ref);
      if (!el) continue;
      if (active) el.setAttribute("data-agent-staged", "true");
      else el.removeAttribute("data-agent-staged");
    } catch {
      // Element may have unmounted.
    }
  }
}

/** Starts observing non-agent human edits in the fixed studio. Idempotent. */
export function startStudioObserver(
  onDelta?: (delta: ObservedDelta) => void,
): () => void {
  if (!stopObserveFn) {
    stopObserveFn = observe((change) => {
      if (change.source === "agent") return;
      const delta: ObservedDelta = {
        label: change.label ?? change.ref ?? "Control",
        key: String(change.key ?? "value"),
        value: change.value,
        previous: change.previous,
        source: String(change.source ?? "mouse"),
        at: Date.now(),
      };
      observedBuffer.push(delta);
      if (observedBuffer.length > MAX_OBSERVED) {
        observedBuffer.splice(0, observedBuffer.length - MAX_OBSERVED);
      }
      onDelta?.(delta);
    });
  }
  return () => {
    stopObserveFn?.();
    stopObserveFn = null;
  };
}

/** Returns recent human edits without clearing the buffer. */
export function peekObservedChanges(): ObservedDelta[] {
  return [...observedBuffer];
}

/** Returns and clears recent human edits when sending context to the Stylist. */
export function drainObservedChanges(): ObservedDelta[] {
  return observedBuffer.splice(0, observedBuffer.length);
}

/** Subscribe to active reversible staging banners (Keep / Revert). */
export function subscribeStagedHandle(
  listener: (active: ActiveStagedHandle | null) => void,
): () => void {
  stageListeners.add(listener);
  listener(activeStaged);
  return () => {
    stageListeners.delete(listener);
  };
}

/**
 * Stages UI-SDK control changes reversibly, marks touched elements with
 * `data-agent-staged="true"`, and exposes Keep / Revert actions.
 */
export async function stageStudioControls(
  label: string,
  changes: Array<{ ref: string; key?: string; value: unknown }>,
  onCustomRevert?: () => void,
): Promise<ActiveStagedHandle> {
  // Clear previous staged highlights cleanly before staging new ones.
  if (activeStaged) {
    setStagedAttributes(activeStaged.refs, false);
    activeStaged = null;
  }

  const staged = changes.length
    ? await stageChanges(studioAgent, changes)
    : { applied: [], revert: async () => [] };

  const refs = staged.applied.map((entry) => entry.ref);
  setStagedAttributes(refs, true);

  const handle: ActiveStagedHandle = {
    label,
    appliedCount: Math.max(staged.applied.length, onCustomRevert ? 1 : 0),
    refs,
    keep: () => {
      setStagedAttributes(refs, false);
      if (activeStaged === handle) {
        activeStaged = null;
        notifyStageListeners();
      }
    },
    revert: async () => {
      setStagedAttributes(refs, false);
      if (staged.applied.length) {
        await staged.revert();
      }
      onCustomRevert?.();
      if (activeStaged === handle) {
        activeStaged = null;
        notifyStageListeners();
      }
    },
  };

  activeStaged = handle;
  notifyStageListeners();
  return handle;
}

/** Reverts only AI-authored changes recorded by UI-SDK history, preserving human edits. */
export async function undoAgentOnly(source: "mouse" | "keyboard" = "mouse") {
  if (activeStaged) {
    await activeStaged.revert();
  }
  return withSource(source, () => studioHistory.undoSource("agent"));
}

/** Returns human-readable descriptions of recorded studio history entries. */
export function describeStudioHistory(): string[] {
  return studioHistory.entries().map(describeEntry);
}

/** Returns true if UI-SDK history has any non-reverted agent entries. */
export function hasUndoableAgentEntries(): boolean {
  return (
    activeStaged !== null ||
    studioHistory
      .entries()
      .some((entry) => entry.source === "agent" && !entry.reverted)
  );
}

import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { CircleCheck, Info, TriangleAlert } from "lucide-react";

// Brings in the motion library, so wait for the first toast.
const SwipeToast = lazy(() => import("./swipe-toast"));

export type ToastTone = "success" | "error" | "info";

export interface ToastOptions {
  title: string;
  description?: string;
  tone?: ToastTone;
  /** Milliseconds before auto-dismiss. 0 keeps the toast until dismissed. */
  duration?: number;
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastItem extends ToastOptions {
  id: number;
  tone: ToastTone;
}

const MAX_TOASTS = 3;
let nextId = 1;
let items: ToastItem[] = [];
const listeners = new Set<() => void>();

const emit = () => {
  for (const l of listeners) l();
};

const dismiss = (id: number) => {
  if (!items.some((t) => t.id === id)) return;
  items = items.filter((t) => t.id !== id);
  emit();
};

function push(options: ToastOptions): number {
  const id = nextId++;
  items = [...items, { ...options, tone: options.tone ?? "info", id }].slice(
    -MAX_TOASTS,
  );
  emit();
  return id;
}

/** Imperative toast API; safe to call outside React. */
export const toast = Object.assign(push, {
  success: (title: string, description?: string) =>
    push({ title, description, tone: "success" }),
  error: (title: string, description?: string) =>
    push({ title, description, tone: "error", duration: 6000 }),
  info: (title: string, description?: string) =>
    push({ title, description, tone: "info" }),
  dismiss,
});

const TONE_ICON: Record<ToastTone, ReactNode> = {
  success: <CircleCheck size={18} />,
  error: <TriangleAlert size={18} />,
  info: <Info size={18} />,
};
const TONE_FUSE: Record<ToastTone, string> = {
  success: "#4f7cf7",
  error: "#e5484d",
  info: "#8b8b93",
};

/** Fixed stacking host; mount once near the app root. */
export function Toaster() {
  const [current, setCurrent] = useState<ToastItem[]>(items);
  useEffect(() => {
    const sync = () => setCurrent([...items]);
    listeners.add(sync);
    return () => {
      listeners.delete(sync);
    };
  }, []);
  if (current.length === 0) return null;
  return (
    <Suspense>
      <div className="toaster-stack">
        {current.map((t) => (
          <SwipeToast
            key={t.id}
            inline
            title={t.title}
            description={t.description}
            icon={TONE_ICON[t.tone]}
            fuseColor={TONE_FUSE[t.tone]}
            duration={t.duration ?? 4000}
            actionLabel={t.actionLabel}
            onAction={t.onAction}
            onClose={() => dismiss(t.id)}
          />
        ))}
      </div>
    </Suspense>
  );
}

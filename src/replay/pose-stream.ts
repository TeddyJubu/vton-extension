import type { PoseBackend, PoseReply, PoseRequest } from "./pose-protocol";

type PoseResult = Extract<PoseReply, { type: "pose" }>;
type Released = Extract<PoseReply, { type: "disposed" }>;
type Frame = { sequence: number; captured: number; bitmap: ImageBitmap };

export function createPoseStream(
  onPose: (pose: PoseResult, latencyMs: number) => void,
  onFailure: (message: string) => void,
  worker = new Worker(new URL("./pose-stream.worker.ts", import.meta.url), { type: "module" }),
  backend: PoseBackend = "cpu",
) {
  const stats = { submitted: 0, sent: 0, results: 0, drops: 0, stale: 0, closedOnMain: 0 };
  let pending: Frame | undefined;
  let active: Omit<Frame, "bitmap"> | undefined;
  let latest = -1;
  let stopping = false;
  let terminated = false;
  let timeout: ReturnType<typeof setTimeout>;
  let resolveStop: (released: Released | null) => void;
  const stopped = new Promise<Released | null>((resolve) => { resolveStop = resolve; });

  function close(bitmap: ImageBitmap) {
    bitmap.close();
    stats.closedOnMain++;
  }

  function send(request: PoseRequest, transfer: Transferable[] = []) {
    worker.postMessage(request, transfer);
  }

  function finish(released: Released | null) {
    if (terminated) return;
    terminated = true;
    stopping = true;
    clearTimeout(timeout);
    if (pending) close(pending.bitmap);
    pending = undefined;
    active = undefined;
    worker.onmessage = null;
    worker.onerror = null;
    worker.onmessageerror = null;
    worker.terminate();
    resolveStop(released);
  }

  function stop() {
    if (stopping) return stopped;
    stopping = true;
    if (pending) {
      stats.drops++;
      close(pending.bitmap);
      pending = undefined;
    }
    timeout = setTimeout(() => finish(null), 1500);
    try {
      send({ type: "dispose" });
    } catch {
      finish(null);
    }
    return stopped;
  }

  function pump() {
    if (!pending || active || stopping) return;
    const { bitmap, sequence, captured } = pending;
    pending = undefined;
    active = { sequence, captured };
    try {
      send({ type: "frame", bitmap, sequence, ...(backend === "cpu" ? {} : { backend }) }, [bitmap]);
      stats.sent++;
    } catch (error) {
      close(bitmap);
      finish(null);
      onFailure(String(error));
    }
  }

  worker.onmessage = ({ data }: MessageEvent<PoseReply>) => {
    if (data.type === "disposed" && stopping) {
      finish(data);
    } else if (data.type === "error" && !stopping) {
      void stop();
      onFailure(data.message);
    } else if (data.type === "pose") {
      if (stopping || active?.sequence !== data.sequence) {
        stats.stale++;
        return;
      }
      const { captured } = active;
      active = undefined;
      stats.results++;
      onPose(data, performance.now() - captured);
      pump();
    }
  };

  worker.onerror = (event) => {
    event.preventDefault();
    const report = !stopping;
    finish(null);
    if (report) onFailure(event.message);
  };
  worker.onmessageerror = () => {
    const report = !stopping;
    finish(null);
    if (report) onFailure("Unable to decode pose worker reply");
  };

  return {
    stats,
    get busy() { return !stopping && Boolean(active || pending); },
    submit(sequence: number, bitmap: ImageBitmap, captured = performance.now()) {
      if (stopping || !Number.isSafeInteger(sequence) || sequence <= latest) {
        stats.stale++;
        close(bitmap);
        return;
      }
      latest = sequence;
      stats.submitted++;
      if (pending) {
        stats.drops++;
        close(pending.bitmap);
      }
      pending = { sequence, captured, bitmap };
      pump();
    },
    stop,
  };
}

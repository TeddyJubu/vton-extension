import { parsePoseBackend } from "../../src/replay/pose-protocol";
import { alignmentError, createFixture } from "../../src/replay/fixture";
import { createAlignment, createCanvasRenderer, frameCount, frameHeight, frameWidth, type ReplayRenderer } from "../../src/replay/reference";

const start = document.querySelector<HTMLButtonElement>("#start")!;
const stop = document.querySelector<HTMLButtonElement>("#stop")!;
const poseSource = document.querySelector<HTMLSelectElement>("#pose")!;
const rendererChoice = document.querySelector<HTMLSelectElement>("#renderer")!;
const stage = document.querySelector<HTMLElement>("#stage")!;
const status = document.querySelector<HTMLParagraphElement>("#status")!;
const metrics = document.querySelector<HTMLPreElement>("#metrics")!;
const canvas = document.querySelector<HTMLCanvasElement>("#preview")!;
let endReplay: (() => Promise<void>) | undefined;

start.onclick = async () => {
  const fixture = createFixture();
  const alignment = createAlignment();
  const canvasRenderer = createCanvasRenderer(canvas);
  let renderer: ReplayRenderer = canvasRenderer;
  let graphics: ReturnType<typeof import("../../src/replay/three-renderer").createThreeRenderer> | undefined;
  let renderFailure = "";
  const cpuMs: number[] = [];
  const frameIntervals: number[] = [];
  const alignmentPx: number[] = [];
  const poseAlignmentPx: number[] = [];
  let previousFrame: number | undefined;
  let scoredPoses = 0;
  const streaming = poseSource.value === "movenet";
  const query = new URLSearchParams(location.search);
  const requestedBackend = parsePoseBackend(query.get("backend"));
  const parity = query.get("parity") === "1";
  const poses: { sequence: number; landmarks: number[]; backend?: string; hardware?: string; fallbackReason?: string; initializationMs?: number; latencyMs: number; acceptedAt: number }[] = [];
  let captureStarted = 0;
  let captureEnded = 0;
  const latencies: number[] = [];
  const inference: number[] = [];
  const tensors: number[] = [];
  let failure = "";
  let poseReady = false;
  let frame = 0;
  let scheduled = 0;
  let cancelled = false;
  start.disabled = true;
  poseSource.disabled = true;
  rendererChoice.disabled = true;
  stop.disabled = false;
  metrics.textContent = "";
  status.textContent = streaming ? "Starting MoveNet replay." : "Replaying synthetic landmarks.";

  let transfer: OffscreenCanvas | undefined;
  let transferContext: OffscreenCanvasRenderingContext2D | null = null;
  let stream: ReturnType<typeof import("../../src/replay/pose-stream").createPoseStream> | undefined;
  endReplay = async () => {
    if (cancelled) return;
    cancelled = true;
    endReplay = undefined;
    cancelAnimationFrame(scheduled);
    stop.disabled = true;
    renderer.dispose();
    if (transfer) {
      transfer.width = 0;
      transfer.height = 0;
    }
    const released = await stream?.stop();
    metrics.textContent = JSON.stringify({
      frames: frame, cpuMs, frameIntervals, alignmentPx, poseAlignmentPx, scoredPoses,
      graphics: graphics?.diagnostics, renderFailure,
      inference, latencies, tensors, stream: stream?.stats, released, failure,
      requestedBackend, poses, captureElapsedMs: Math.max(0, captureEnded - captureStarted),
    });
    start.disabled = false;
    poseSource.disabled = false;
    rendererChoice.disabled = false;
    status.textContent = frame === (parity && streaming ? 12 : frameCount) ? `Completed ${frame} frames.` : "Replay stopped.";
  };

  if (rendererChoice.value === "three") {
    try {
      const { createThreeRenderer } = await import("../../src/replay/three-renderer");
      if (cancelled) return;
      graphics = createThreeRenderer(stage, canvas, fixture.source, renderer);
      renderer = graphics;
    } catch (error) {
      renderFailure = String(error);
      status.textContent = "WebGL2 unavailable. Using Canvas 2D.";
    }
  }

  if (streaming) {
    try {
      const { createPoseStream } = await import("../../src/replay/pose-stream");
      if (cancelled) return;
      transfer = new OffscreenCanvas(frameWidth, frameHeight);
      transferContext = transfer.getContext("2d");
      if (!transferContext) throw new Error("Offscreen canvas is unavailable");
      stream = createPoseStream((result, latency) => {
        poses.push({ sequence: result.sequence, landmarks: [...result.landmarks], backend: result.backend, hardware: result.hardware, fallbackReason: result.fallbackReason, initializationMs: result.initializationMs, latencyMs: latency, acceptedAt: performance.now() - captureStarted });
        poseReady = alignment.update(result.landmarks);
        if (result.landmarks.length === 51 && result.landmarks.every(Number.isFinite)) scoredPoses++;
        if (poseReady) poseAlignmentPx.push(alignmentError(alignment.vertices, result.sequence));
        latencies.push(latency);
        inference.push(result.inferenceMs);
        tensors.push(result.tensors);
      }, (message) => {
        failure = message;
        status.textContent = "MoveNet failed. Replaying fixture landmarks.";
      }, undefined, requestedBackend);
    } catch (error) {
      failure = String(error);
      status.textContent = "MoveNet unavailable. Replaying fixture landmarks.";
    }
  }

  const totalFrames = parity && streaming ? 12 : frameCount;
  const finishBy = performance.now() + (parity ? 60000 : 10000);
  captureStarted = performance.now();
  function draw(timestamp: number) {
    const measuring = frame < totalFrames && (!parity || !stream?.busy);
    const started = performance.now();
    if (measuring && previousFrame !== undefined) frameIntervals.push(timestamp - previousFrame);
    previousFrame = timestamp;
    if (measuring) {
      captureEnded = performance.now();
      const { pose } = fixture.draw(parity ? frame * 10 : frame);
      if (stream && !failure && transferContext && transfer) {
        transferContext.drawImage(fixture.source, 0, 0);
        stream.submit(parity ? frame * 10 : frame, transfer.transferToImageBitmap());
      } else {
        poseReady = alignment.update(pose);
      }
      if (poseReady) alignmentPx.push(alignmentError(alignment.vertices, parity ? frame * 10 : frame));
      frame++;
    }
    const vertices = poseReady ? alignment.vertices : undefined;
    try {
      renderer.draw(fixture.source, vertices);
    } catch (error) {
      if (renderer === canvasRenderer) throw error;
      renderFailure = String(error);
      status.textContent = "WebGL2 rendering failed. Using Canvas 2D.";
      renderer.dispose();
      renderer = canvasRenderer;
      renderer.draw(fixture.source, vertices);
    }
    if (measuring) cpuMs.push(performance.now() - started);
    if ((frame === totalFrames && !stream?.busy) || performance.now() >= finishBy) {
      if (frame !== totalFrames || stream?.busy) failure = "Timed out waiting for the final pose";
      void endReplay?.();
    } else {
      scheduled = requestAnimationFrame(draw);
    }
  }

  scheduled = requestAnimationFrame(draw);
};

stop.onclick = () => { void endReplay?.(); };
window.addEventListener("pagehide", () => { void endReplay?.(); });

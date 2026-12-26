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
    });
    start.disabled = false;
    poseSource.disabled = false;
    rendererChoice.disabled = false;
    status.textContent = frame === frameCount ? `Completed ${frame} frames.` : "Replay stopped.";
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
        poseReady = alignment.update(result.landmarks);
        if (result.landmarks.length === 51 && result.landmarks.every(Number.isFinite)) scoredPoses++;
        if (poseReady) poseAlignmentPx.push(alignmentError(alignment.vertices, result.sequence));
        latencies.push(latency);
        inference.push(result.inferenceMs);
        tensors.push(result.tensors);
      }, (message) => {
        failure = message;
        status.textContent = "MoveNet failed. Replaying fixture landmarks.";
      });
    } catch (error) {
      failure = String(error);
      status.textContent = "MoveNet unavailable. Replaying fixture landmarks.";
    }
  }

  const finishBy = performance.now() + 10000;
  function draw(timestamp: number) {
    const measuring = frame < frameCount;
    const started = performance.now();
    if (measuring && previousFrame !== undefined) frameIntervals.push(timestamp - previousFrame);
    previousFrame = timestamp;
    if (frame < frameCount) {
      const { pose } = fixture.draw(frame);
      if (stream && !failure && transferContext && transfer) {
        transferContext.drawImage(fixture.source, 0, 0);
        stream.submit(frame, transfer.transferToImageBitmap());
      } else {
        poseReady = alignment.update(pose);
      }
      if (poseReady) alignmentPx.push(alignmentError(alignment.vertices, frame));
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
    if (frame === frameCount && (!stream?.busy || performance.now() >= finishBy)) {
      if (stream?.busy) failure = "Timed out waiting for the final pose";
      void endReplay?.();
    } else {
      scheduled = requestAnimationFrame(draw);
    }
  }

  scheduled = requestAnimationFrame(draw);
};

stop.onclick = () => { void endReplay?.(); };
window.addEventListener("pagehide", () => { void endReplay?.(); });

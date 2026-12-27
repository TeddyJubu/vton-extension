import "@tensorflow/tfjs-backend-cpu";
import "@tensorflow/tfjs-backend-webgl";
import "@tensorflow/tfjs-backend-webgpu";
import { loadGraphModel, type GraphModel } from "@tensorflow/tfjs-converter";
import { backend as currentBackend, browser, cast, expandDims, getBackend, memory, ready, removeBackend, setBackend, tidy, type Tensor } from "@tensorflow/tfjs-core";
import { letterbox, mapLandmarks, modelSize, type PoseBackend, type PoseReply, type PoseRequest } from "./pose-protocol";

const canvas = new OffscreenCanvas(modelSize, modelSize);
const context = canvas.getContext("2d", { willReadFrequently: true })!;
let model: Promise<GraphModel> | undefined;
let modelLoads = 0;
let closedBitmaps = 0;
let work: Promise<void> | undefined;
let stopping = false;
let selected: PoseBackend = "cpu";
let backendReady = false;
let hardware = "CPU";
let fallbackReason = "";
let initializationMs = 0;

function send(reply: PoseReply) {
  const transfer = reply.type === "pose" ? [reply.landmarks.buffer as ArrayBuffer] : [];
  self.postMessage(reply, { transfer });
}

async function activate(requested: PoseBackend) {
  if (requested === "webgpu") {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter(options?: { powerPreference: "high-performance" }): Promise<{ info?: { vendor?: string; architecture?: string; device?: string; description?: string; isFallbackAdapter?: boolean }; isFallbackAdapter?: boolean } | null> } }).gpu;
    const adapter = await gpu?.requestAdapter({ powerPreference: "high-performance" });
    if (!adapter || adapter.isFallbackAdapter || adapter.info?.isFallbackAdapter) throw new Error("Hardware WebGPU adapter unavailable");
    const info = adapter.info;
    hardware = [info?.vendor, info?.architecture, info?.device, info?.description].filter(Boolean).join(" ") || "WebGPU adapter (identity unavailable)";
  }
  if (!await setBackend(requested)) throw new Error(`Cannot initialize ${requested}`);
  await ready();
  if (getBackend() !== requested) throw new Error("Requested backend was not selected");
  selected = requested;
  backendReady = true;
  if (requested === "webgl") {
    const gl = (currentBackend() as unknown as { getGPGPUContext(): { gl: WebGLRenderingContext } }).getGPGPUContext().gl;
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    hardware = String(gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER));
    if (/swiftshader|llvmpipe|software/i.test(hardware)) throw new Error("Software WebGL renderer is not an accelerated backend");
  } else if (requested === "cpu") hardware = "CPU";
}

async function releaseModel() {
  const graph = await model?.catch(() => undefined);
  graph?.dispose();
  model = undefined;
}

async function fallBack(error: unknown) {
  fallbackReason = String(error).slice(0, 500);
  await releaseModel();
  const failed = getBackend();
  await activate("cpu");
  if (failed && failed !== "cpu") {
    try { removeBackend(failed); } catch { /* the worker terminates on disposal */ }
  }
}

async function getModel(requested: PoseBackend) {
  if (!model) {
    const started = performance.now();
    try {
      await activate(fallbackReason ? "cpu" : requested);
    } catch (error) {
      if (requested === "cpu") throw error;
      await fallBack(error);
    }
    modelLoads++;
    model = loadGraphModel(new URL("/pose/model.json", self.location.origin).href);
    const graph = await model;
    initializationMs = performance.now() - started;
    return graph;
  }
  return model;
}

async function predict(graph: GraphModel, pixels: ImageData, width: number, height: number) {
  const output = tidy(() => graph.predict(expandDims(cast(browser.fromPixels(pixels), "int32"))) as Tensor);
  try {
    const landmarks = mapLandmarks(await output.data() as Float32Array, width, height);
    if (!landmarks.every(Number.isFinite)) throw new Error("Pose output contains non-finite landmarks");
    return landmarks;
  } finally { output.dispose(); }
}

async function infer({ bitmap, sequence, backend: requested = "cpu" }: Extract<PoseRequest, { type: "frame" }>) {
  const { width, height } = bitmap;
  try {
    const { scale, x, y } = letterbox(width, height);
    context.clearRect(0, 0, modelSize, modelSize);
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, x, y, width * scale, height * scale);
  } finally {
    bitmap.close();
    closedBitmaps++;
  }

  let graph;
  try { graph = await getModel(requested); }
  catch (error) {
    if (selected === "cpu" || requested === "cpu") throw error;
    await fallBack(error);
    graph = await getModel("cpu");
  }
  if (stopping) return;
  const started = performance.now();
  const pixels = context.getImageData(0, 0, modelSize, modelSize);
  let landmarks;
  try {
    landmarks = await predict(graph, pixels, width, height);
  } catch (error) {
    if (selected === "cpu") throw error;
    await fallBack(error);
    if (stopping) return;
    landmarks = await predict(await getModel("cpu"), pixels, width, height);
  }
  if (!stopping) send({ type: "pose", sequence, landmarks, inferenceMs: performance.now() - started, tensors: memory().numTensors, backend: selected, hardware, fallbackReason, initializationMs });
}

self.onmessage = ({ data }: MessageEvent<PoseRequest>) => {
  if (data.type === "frame") {
    if (stopping || work) {
      data.bitmap.close();
      closedBitmaps++;
      return;
    }
    work = infer(data).catch((error: unknown) => {
      if (!stopping) send({ type: "error", message: String(error) });
    }).finally(() => { work = undefined; });
    return;
  }
  if (stopping) return;
  stopping = true;
  void (async () => {
    await work;
    await releaseModel();
    canvas.width = 0;
    canvas.height = 0;
    const tensors = backendReady ? memory().numTensors : 0;
    if (selected !== "cpu") {
      try { removeBackend(selected); } catch { /* termination still releases the GPU context */ }
    }
    send({ type: "disposed", modelLoads, closedBitmaps, tensors });
  })();
};

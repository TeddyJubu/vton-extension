import "@tensorflow/tfjs-backend-cpu";
import { loadGraphModel, type GraphModel } from "@tensorflow/tfjs-converter";
import { browser, cast, expandDims, memory, tidy, type Tensor } from "@tensorflow/tfjs-core";
import { letterbox, mapLandmarks, modelSize, type PoseReply, type PoseRequest } from "./pose-protocol";

const canvas = new OffscreenCanvas(modelSize, modelSize);
const context = canvas.getContext("2d", { willReadFrequently: true })!;
let model: Promise<GraphModel> | undefined;
let modelLoads = 0;
let closedBitmaps = 0;
let work: Promise<void> | undefined;
let stopping = false;

function send(reply: PoseReply) {
  const transfer = reply.type === "pose" ? [reply.landmarks.buffer as ArrayBuffer] : [];
  self.postMessage(reply, { transfer });
}

async function infer({ bitmap, sequence }: Extract<PoseRequest, { type: "frame" }>) {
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

  if (!model) {
    modelLoads++;
    model = loadGraphModel(new URL("/pose/model.json", self.location.origin).href);
  }
  const graph = await model;
  if (stopping) return;
  const started = performance.now();
  const pixels = context.getImageData(0, 0, modelSize, modelSize);
  const output = tidy(() => graph.predict(expandDims(cast(browser.fromPixels(pixels), "int32"))) as Tensor);
  let landmarks;
  try {
    landmarks = mapLandmarks(await output.data() as Float32Array, width, height);
  } finally {
    output.dispose();
  }
  if (!stopping) {
    send({ type: "pose", sequence, landmarks, inferenceMs: performance.now() - started, tensors: memory().numTensors });
  }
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
    const graph = await model?.catch(() => undefined);
    graph?.dispose();
    model = undefined;
    canvas.width = 0;
    canvas.height = 0;
    send({ type: "disposed", modelLoads, closedBitmaps, tensors: memory().numTensors });
  })();
};

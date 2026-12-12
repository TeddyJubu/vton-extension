import "@tensorflow/tfjs-backend-cpu";
import { loadGraphModel } from "@tensorflow/tfjs-converter";
import {
  browser,
  cast,
  expandDims,
  tidy,
  type Tensor,
} from "@tensorflow/tfjs-core";
import type { Person } from "./person";

// MoveNet Lightning, bundled in public/pose (Apache 2.0). Nothing is uploaded.
const size = 192;

self.onmessage = async ({ data: src }: MessageEvent<string>) => {
  const [model, photo] = await Promise.all([
    loadGraphModel(new URL("/pose/model.json", self.location.origin).href),
    fetch(src)
      .then((response) => response.blob())
      .then(createImageBitmap),
  ]);
  const canvas = new OffscreenCanvas(size, size);
  const context = canvas.getContext("2d")!;
  const scale = size / Math.max(photo.width, photo.height);
  const width = photo.width * scale;
  const height = photo.height * scale;
  context.imageSmoothingQuality = "high";
  context.drawImage(
    photo,
    (size - width) / 2,
    (size - height) / 2,
    width,
    height,
  );
  const pixels = context.getImageData(0, 0, size, size);
  const keypoints = await tidy(
    () =>
      model.predict(
        expandDims(cast(browser.fromPixels(pixels), "int32")),
      ) as Tensor,
  ).data();
  // Each of the 17 keypoints is [y, x, score].
  const best = (...points: number[]) =>
    Math.max(...points.map((point) => keypoints[point * 3 + 2]!));
  // Tuned on 258 labelled photos: flat garments score up to 0.49 for a face.
  const person = best(0, 1, 2) >= 0.5;
  // Long dresses and sarees hide the feet, so the ankle bar is low; some
  // shin-length crops pass too.
  const full = best(13, 14) >= 0.3 && best(15, 16) >= 0.24;
  self.postMessage(
    (person ? (full ? "full" : "partial") : "none") satisfies Person,
  );
};

// Report a failed load or decode to the page's error handler.
self.onunhandledrejection = ({ reason }: PromiseRejectionEvent) => {
  throw reason;
};

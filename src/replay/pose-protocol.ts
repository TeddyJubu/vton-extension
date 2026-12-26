import type { Landmarks } from "./reference";

export const modelSize = 192;

export function letterbox(width: number, height: number) {
  const scale = modelSize / Math.max(width, height);
  const x = (modelSize - width * scale) / 2;
  const y = (modelSize - height * scale) / 2;
  return { scale, x, y };
}

export function mapLandmarks(raw: Float32Array, width: number, height: number): Landmarks {
  if (raw.length !== 51) throw new Error(`Unexpected MoveNet output length ${raw.length}`);
  const { scale, x, y } = letterbox(width, height);
  const source = new Float32Array(raw.length);
  for (let offset = 0; offset < raw.length; offset += 3) {
    source[offset] = (raw[offset + 1]! * modelSize - x) / scale;
    source[offset + 1] = (raw[offset]! * modelSize - y) / scale;
    source[offset + 2] = raw[offset + 2]!;
  }
  return source;
}

export type PoseRequest =
  | { type: "frame"; sequence: number; bitmap: ImageBitmap }
  | { type: "dispose" };

export type PoseReply =
  | { type: "pose"; sequence: number; landmarks: Landmarks; inferenceMs: number; tensors: number }
  | { type: "error"; message: string }
  | { type: "disposed"; modelLoads: number; closedBitmaps: number; tensors: number };

import { frameHeight, frameWidth, landmarkCount } from "./reference";

const joints = [
  [160, 98], [170, 94], [150, 94], [184, 101], [136, 101],
  [205, 174], [115, 174], [223, 250], [97, 250],
  [229, 326], [91, 326], [188, 349], [132, 349],
  [191, 455], [129, 455], [194, 560], [126, 560],
] as const;
const bones = [
  [5, 7], [7, 9], [6, 8], [8, 10],
  [11, 13], [13, 15], [12, 14], [14, 16],
] as const;

const overlayJoints = [6, 5, 12, 11] as const;

function shift(sequence: number) {
  return Math.round(24 * Math.sin(sequence * Math.PI / 30));
}

// Root mean square Euclidean error across the four fixture anchors, in source pixels.
export function alignmentError(vertices: Float32Array, sequence: number) {
  const xShift = shift(sequence);
  let squared = 0;
  for (const [corner, joint] of overlayJoints.entries()) {
    const [x, y] = joints[joint];
    squared += (vertices[corner * 2]! - x - xShift) ** 2 + (vertices[corner * 2 + 1]! - y) ** 2;
  }
  return Math.sqrt(squared / overlayJoints.length);
}

export function createFixture() {
  const source = document.createElement("canvas");
  source.width = frameWidth;
  source.height = frameHeight;
  const context = source.getContext("2d");
  if (!context) throw new Error("Fixture canvas is unavailable");
  const pose = new Float32Array(landmarkCount * 3);
  const truth = new Float32Array(8);

  const draw = (sequence: number) => {
    const xShift = shift(sequence);
    for (const [i, [x, y]] of joints.entries()) {
      pose[i * 3] = x + xShift;
      pose[i * 3 + 1] = y;
      pose[i * 3 + 2] = 1;
    }
    for (const [corner, joint] of overlayJoints.entries()) {
      truth[corner * 2] = pose[joint * 3]!;
      truth[corner * 2 + 1] = pose[joint * 3 + 1]!;
    }
    context.fillStyle = "#e9e9ec";
    context.fillRect(0, 0, frameWidth, frameHeight);
    context.lineCap = "round";
    for (const [from, to] of bones) {
      context.strokeStyle = from < 11 ? "#c98f6b" : "#2c4a7c";
      context.lineWidth = from < 11 ? 18 : 34;
      context.beginPath();
      context.moveTo(pose[from * 3]!, pose[from * 3 + 1]!);
      context.lineTo(pose[to * 3]!, pose[to * 3 + 1]!);
      context.stroke();
    }
    context.fillStyle = "#7c2d42";
    context.beginPath();
    for (const corner of [0, 1, 3, 2]) {
      context.lineTo(truth[corner * 2]!, truth[corner * 2 + 1]!);
    }
    context.closePath();
    context.fill();
    context.fillStyle = "#c98f6b";
    context.beginPath();
    context.ellipse(160 + xShift, 99, 29, 39, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = "#2a1c16";
    for (const x of [150, 170]) {
      context.beginPath();
      context.arc(x + xShift, 94, 3, 0, Math.PI * 2);
      context.fill();
    }
    return { pose, truth };
  };

  return { source, draw };
}

export const landmarkCount = 17;
export const frameWidth = 320;
export const frameHeight = 640;
export const frameCount = 120;

// Interleaved source-pixel x, y, confidence in MoveNet order.
export type Landmarks = Float32Array;

const torso = [6, 5, 12, 11] as const;

export function createAlignment(alpha = 0.35, minimumScore = 0.3) {
  // Top left, top right, bottom left, bottom right, in source pixels.
  const vertices = new Float32Array(8);
  let ready = false;

  return {
    vertices,
    update(pose: Landmarks) {
      if (pose.length !== landmarkCount * 3 || !torso.every((index) => {
        const offset = index * 3;
        return Number.isFinite(pose[offset]) && Number.isFinite(pose[offset + 1]) &&
          Number.isFinite(pose[offset + 2]) && pose[offset + 2]! >= minimumScore;
      })) return ready;

      for (const [corner, joint] of torso.entries()) {
        const offset = joint * 3;
        for (let axis = 0; axis < 2; axis++) {
          const i = corner * 2 + axis;
          const target = pose[offset + axis]!;
          const previous = vertices[i]!;
          vertices[i] = ready ? previous + alpha * (target - previous) : target;
        }
      }
      ready = true;
      return ready;
    },
  };
}

export interface ReplayRenderer {
  draw(source: HTMLCanvasElement, vertices?: Float32Array): void;
  dispose(): void;
}

export function createCanvasRenderer(canvas: HTMLCanvasElement): ReplayRenderer {
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas 2D is unavailable");
  return {
    draw(source, vertices) {
      context.drawImage(source, 0, 0, canvas.width, canvas.height);
      if (!vertices) return;
      context.fillStyle = "rgba(37, 99, 235, 0.60)";
      context.beginPath();
      for (const i of [0, 2, 6, 4]) {
        context.lineTo(vertices[i]! * canvas.width / frameWidth, vertices[i + 1]! * canvas.height / frameHeight);
      }
      context.closePath();
      context.fill();
    },
    dispose() {
      context.clearRect(0, 0, canvas.width, canvas.height);
    },
  };
}

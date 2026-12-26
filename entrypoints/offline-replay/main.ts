import { createFixture } from "../../src/replay/fixture";
import { createAlignment, createCanvasRenderer, frameCount } from "../../src/replay/reference";

const start = document.querySelector<HTMLButtonElement>("#start")!;
const stop = document.querySelector<HTMLButtonElement>("#stop")!;
const status = document.querySelector<HTMLParagraphElement>("#status")!;
const canvas = document.querySelector<HTMLCanvasElement>("#preview")!;
let endReplay: (() => void) | undefined;

start.onclick = () => {
  const fixture = createFixture();
  const alignment = createAlignment();
  const renderer = createCanvasRenderer(canvas);
  let frame = 0;
  let scheduled: number;
  start.disabled = true;
  stop.disabled = false;
  status.textContent = "Replaying synthetic landmarks.";

  endReplay = () => {
    cancelAnimationFrame(scheduled);
    renderer.dispose();
    endReplay = undefined;
    start.disabled = false;
    stop.disabled = true;
    status.textContent = frame === frameCount ? `Completed ${frame} frames.` : "Replay stopped.";
  };

  function draw() {
    const { pose } = fixture.draw(frame++);
    const valid = alignment.update(pose);
    renderer.draw(fixture.source, valid ? alignment.vertices : undefined);
    if (frame === frameCount) endReplay?.();
    else scheduled = requestAnimationFrame(draw);
  }

  scheduled = requestAnimationFrame(draw);
};

stop.onclick = () => endReplay?.();
window.addEventListener("pagehide", () => endReplay?.());

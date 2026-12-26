import {
  BufferAttribute, BufferGeometry, CanvasTexture, DataTexture, DynamicDrawUsage,
  Mesh, MeshBasicMaterial, OrthographicCamera, PlaneGeometry, Scene, SRGBColorSpace,
  WebGLRenderer,
} from "three";
import { createAdaptiveDpr, frameBudgetMs } from "./adaptive-dpr";
import { frameHeight, frameWidth, type ReplayRenderer } from "./reference";

type TimerExtension = { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number };

export function createThreeRenderer(
  stage: HTMLElement,
  fallbackCanvas: HTMLCanvasElement,
  source: HTMLCanvasElement,
  fallback: ReplayRenderer,
) {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = fallbackCanvas.style.cssText;
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "Synthetic torso alignment preview (WebGL2)");
  const context = canvas.getContext("webgl2", { antialias: false });
  if (!context) throw new Error("WebGL2 is unavailable");

  const gl = context;
  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ canvas, context: gl });
  } catch (error) {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    throw error;
  }
  const camera = new OrthographicCamera(0, frameWidth, frameHeight, 0, 0.1, 10);
  camera.position.z = 2;
  const scene = new Scene();

  const background = new CanvasTexture(source);
  background.colorSpace = SRGBColorSpace;
  const photoGeometry = new PlaneGeometry(frameWidth, frameHeight);
  const photoMaterial = new MeshBasicMaterial({ map: background });
  const photo = new Mesh(photoGeometry, photoMaterial);
  photo.position.set(frameWidth / 2, frameHeight / 2, 0);
  scene.add(photo);

  const positions = new Float32Array(12);
  const position = new BufferAttribute(positions, 3).setUsage(DynamicDrawUsage);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", position);
  geometry.setAttribute("uv", new BufferAttribute(new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]), 2));
  geometry.setIndex([0, 2, 1, 2, 3, 1]);
  const garment = new DataTexture(new Uint8Array([37, 99, 235, 153]), 1, 1);
  garment.colorSpace = SRGBColorSpace;
  garment.needsUpdate = true;
  const material = new MeshBasicMaterial({ map: garment, transparent: true, depthWrite: false });
  const mesh = new Mesh(geometry, material);
  mesh.position.z = 0.1;
  mesh.frustumCulled = false;
  scene.add(mesh);

  const debug = gl.getExtension("WEBGL_debug_renderer_info");
  const hardware = String(gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER));
  let timer = gl.getExtension("EXT_disjoint_timer_query_webgl2") as TimerExtension | null;
  let query: WebGLQuery | null = null;
  let lost = false;
  let disposed = false;
  const dpr = createAdaptiveDpr(devicePixelRatio);
  const diagnostics = {
    hardware,
    timerAvailable: Boolean(timer),
    gpuMs: [] as number[],
    rendererCpuMs: [] as number[],
    dpr: [dpr.ratio],
    contextLosses: 0,
    restorations: 0,
    canvasFrames: 0,
    peak: { geometries: 0, textures: 0, programs: 0, calls: 0, triangles: 0 },
    afterDispose: undefined as { geometries: number; textures: number; programs: number } | undefined,
  };

  function onLost(event: Event) {
    event.preventDefault();
    lost = true;
    query = null;
    diagnostics.contextLosses++;
    canvas.hidden = true;
    fallbackCanvas.hidden = false;
  }

  function onRestored() {
    lost = false;
    timer = gl.getExtension("EXT_disjoint_timer_query_webgl2") as TimerExtension | null;
    diagnostics.restorations++;
    sizeDirty = true;
    background.needsUpdate = true;
    garment.needsUpdate = true;
    canvas.hidden = false;
    fallbackCanvas.hidden = true;
  }

  let sizeDirty = true;
  const resize = new ResizeObserver(() => { sizeDirty = true; });
  resize.observe(stage);
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);
  stage.append(canvas);
  fallbackCanvas.hidden = true;

  return {
    diagnostics,
    draw(_source: HTMLCanvasElement, vertices?: Float32Array) {
      if (disposed) return;
      if (lost || gl.isContextLost()) {
        diagnostics.canvasFrames++;
        fallback.draw(source, vertices);
        return;
      }

      const started = performance.now();
      if (sizeDirty) {
        renderer.setPixelRatio(dpr.ratio);
        renderer.setSize(Math.max(1, stage.clientWidth), Math.max(1, stage.clientHeight), false);
        sizeDirty = false;
      }
      background.needsUpdate = true;
      mesh.visible = Boolean(vertices);
      if (vertices) {
        for (let i = 0; i < 4; i++) {
          positions[i * 3] = vertices[i * 2]!;
          positions[i * 3 + 1] = frameHeight - vertices[i * 2 + 1]!;
        }
        position.needsUpdate = true;
      }

      let gpuMs: number | undefined;
      if (timer && query && gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
        if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) {
          const elapsed = Number(gl.getQueryParameter(query, gl.QUERY_RESULT)) / 1e6;
          gpuMs = elapsed;
          diagnostics.gpuMs.push(elapsed);
        }
        gl.deleteQuery(query);
        query = null;
      }
      let measuring = false;
      if (timer && !query) {
        query = gl.createQuery();
        if (query) {
          gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
          measuring = true;
        }
      }
      try {
        renderer.render(scene, camera);
      } finally {
        if (timer && measuring) gl.endQuery(timer.TIME_ELAPSED_EXT);
      }

      const cpuMs = performance.now() - started;
      diagnostics.rendererCpuMs.push(cpuMs);
      const before = dpr.ratio;
      // GPU queries complete asynchronously. An idle CPU sample between queries
      // is not evidence that an overloaded GPU has recovered.
      const canSample = !timer || gpuMs !== undefined || cpuMs > frameBudgetMs;
      if (canSample && dpr.sample(Math.max(cpuMs, gpuMs ?? 0)) !== before) {
        diagnostics.dpr.push(dpr.ratio);
        sizeDirty = true;
      }
      const { memory, programs, render } = renderer.info;
      const peak = diagnostics.peak;
      peak.geometries = Math.max(peak.geometries, memory.geometries);
      peak.textures = Math.max(peak.textures, memory.textures);
      peak.programs = Math.max(peak.programs, programs?.length ?? 0);
      peak.calls = Math.max(peak.calls, render.calls);
      peak.triangles = Math.max(peak.triangles, render.triangles);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      resize.disconnect();
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      if (query && !lost) gl.deleteQuery(query);
      geometry.dispose();
      photoGeometry.dispose();
      background.dispose();
      garment.dispose();
      material.dispose();
      photoMaterial.dispose();
      const { memory, programs } = renderer.info;
      diagnostics.afterDispose = { geometries: memory.geometries, textures: memory.textures, programs: programs?.length ?? 0 };
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
      fallbackCanvas.hidden = false;
      fallback.dispose();
    },
  };
}

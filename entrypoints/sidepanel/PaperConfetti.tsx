import { useEffect, useRef } from "react";

const colors = ["#b066ff", "#d4a6ff", "#ffffff", "#8b5cf6", "#f0dcff"];
const count = 144;
const stride = 12;
const step = 1 / 120;

const vertex = `#version 300 es
in vec3 aPos;
in vec3 aRotation;
in vec2 aSize;
in vec3 aColor;
in float aStyle;
uniform vec2 uView;
out vec3 vNormal;
out vec3 vColor;
out vec2 vUv;
flat out float vStyle;
void main() {
  int column = gl_VertexID / 2;
  vec2 corner = vec2(float(column) / 6.0 - 0.5, float(gl_VertexID % 2) - 0.5);
  vec3 c = cos(aRotation), s = sin(aRotation);
  mat3 rotation = mat3(c.z,s.z,0, -s.z,c.z,0, 0,0,1)
                * mat3(c.y,0,-s.y, 0,1,0, s.y,0,c.y)
                * mat3(1,0,0, 0,c.x,s.x, 0,-s.x,c.x);
  float curl = aSize.x > 3.0 * aSize.y ? 0.8 : 0.16;
  float z = curl * aSize.x * 0.14 * (4.0 * corner.x * corner.x - 1.0);
  vec3 world = aPos + rotation * vec3(corner * aSize, z);
  float focal = uView.y * 1.58;
  vec2 xy = (world.xy / uView - 0.5) * focal / max(focal - world.z, 1.0);
  gl_Position = vec4(xy * vec2(2,-2), -world.z / 4000.0, 1.0);
  vNormal = rotation * normalize(vec3(-curl * 1.12 * corner.x, 0, 1));
  vUv = corner;
  vColor = aColor;
  vStyle = aStyle;
}`;

const fragment = `#version 300 es
precision highp float;
in vec3 vNormal;
in vec3 vColor;
in vec2 vUv;
flat in float vStyle;
out vec4 outColor;
void main() {
  if (mod(vStyle, 2.0) > 0.5 && dot(vUv,vUv) > 0.25) discard;
  vec3 n = normalize(vNormal);
  if (n.z < 0.0) n = -n;
  vec3 light = normalize(vec3(-0.38,-0.62,0.68));
  vec3 base = gl_FrontFacing ? vColor : vColor * 0.93;
  float diffuse = dot(n,light);
  vec3 color = base * (0.66 + 0.5 * max(diffuse,0.0) + 0.24 * max(-diffuse,0.0));
  if (vStyle >= 2.0) {
    float shine = max(dot(reflect(vec3(0,0,-1), n), light), 0.0);
    color += base * pow(shine,3.0) * 0.75 + mix(base, vec3(1), 0.6) * pow(shine,18.0);
  }
  outColor = vec4(color, 1.0);
}`;

function createLayer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: true });
  if (!gl) return;
  const program = gl.createProgram()!;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return;
  }
  gl.useProgram(program);
  const view = gl.getUniformLocation(program, "uView");
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  let offset = 0;
  for (const [name, size] of Object.entries({
    aPos: 3,
    aRotation: 3,
    aSize: 2,
    aColor: 3,
    aStyle: 1,
  })) {
    const index = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(index);
    gl.vertexAttribPointer(
      index,
      size,
      gl.FLOAT,
      false,
      stride * 4,
      offset * 4,
    );
    gl.vertexAttribDivisor(index, 1);
    offset += size;
  }
  gl.enable(gl.DEPTH_TEST);
  return {
    draw(data: Float32Array, width: number, height: number) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform2f(view, width, height);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 14, count);
    },
    dispose() {
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    },
  };
}

function cannons(width: number, height: number) {
  return Array.from({ length: count }, (_, i) => {
    const side = i % 2 ? 1 : -1;
    const angle = ((12 + Math.random() * 34) * Math.PI) / 180;
    const speed = height * (1.7 + Math.random() * 1.6);
    const size = 6 + Math.random() * 4;
    const shape = Math.floor(Math.random() * 4);
    const color = colors[i % colors.length]!;
    const rgb = parseInt(color.slice(1), 16);
    return {
      x: side > 0 ? -6 : width + 6,
      y: height + 6,
      z: Math.random() * 100 - 50,
      vx: (side * Math.sin(angle) * speed * width) / height,
      vy: -Math.cos(angle) * speed,
      phase: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 25,
      w: size * [1.35, 1, 1, 3.4][shape]!,
      h: size * [0.7, 1, 1, 0.38][shape]!,
      style: (shape === 2 ? 1 : 0) + (Math.random() < 0.28 ? 2 : 0),
      color,
      rgb: [rgb >> 16, (rgb >> 8) & 255, rgb & 255].map((c) => c / 255),
    };
  });
}

export function PaperConfetti({ onFinish }: { onFinish: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    if (motion.matches) {
      onFinish();
      return;
    }
    const element = host.current!;
    const width = element.clientWidth,
      height = element.clientHeight;
    let canvas = document.createElement("canvas");
    const layer = createLayer(canvas);
    // A canvas that acquired WebGL cannot switch to a 2D context.
    if (!layer) canvas = document.createElement("canvas");
    const ctx = layer ? null : canvas.getContext("2d");
    const ratio = Math.min(2, devicePixelRatio);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx?.scale(ratio, ratio);
    element.append(canvas);
    const pieces = cannons(width, height);
    const data = new Float32Array(count * stride);
    const start = performance.now();
    let elapsed = 0;
    let frame = 0;
    function tick(now: number) {
      const age = (now - start) / 1000;
      if (age >= 3.5) {
        onFinish();
        return;
      }
      while (elapsed < age) {
        elapsed += step;
        for (const p of pieces) {
          p.vx += (65 * Math.sin(elapsed * 5 + p.phase) - p.vx) * 2 * step;
          p.vy += (height * 1.45 - p.vy * 2.3) * step;
          p.x += p.vx * step;
          p.y += p.vy * step;
        }
      }
      ctx?.clearRect(0, 0, width, height);
      const fade = Math.min(1, (3.5 - age) / 0.6);
      pieces.forEach((p, i) => {
        const spin = p.phase + p.spin * age;
        const w = p.w * fade,
          h = p.h * fade;
        if (ctx) {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(spin * 0.45);
          ctx.scale(1, Math.cos(spin));
          ctx.fillStyle = p.color;
          if (p.style % 2) {
            ctx.beginPath();
            ctx.arc(0, 0, w / 2, 0, 2 * Math.PI);
            ctx.fill();
          } else ctx.fillRect(-w / 2, -h / 2, w, h);
          ctx.restore();
        } else {
          data.set(
            [
              p.x,
              p.y,
              p.z,
              spin,
              spin * 0.7,
              spin * 0.45,
              w,
              h,
              ...p.rgb,
              p.style,
            ],
            i * stride,
          );
        }
      });
      layer?.draw(data, width, height);
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    motion.addEventListener("change", onFinish);
    return () => {
      motion.removeEventListener("change", onFinish);
      cancelAnimationFrame(frame);
      layer?.dispose();
      canvas.remove();
    };
  }, [onFinish]);
  return <div className="download-confetti" ref={host} aria-hidden="true" />;
}

import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { LoaderCircle } from "lucide-react";
import { cn } from "../../lib/utils";

const COMPONENT_THEME = {
  "--ease-spring": "cubic-bezier(0.175, 0.885, 0.32, 1.275)",
  "--squircle-shadow": "0 16px 18px oklch(0 0 0 / 0.24)",
} as React.CSSProperties;

const halftoneGlassSquircleVariants = cva(
  "relative inline-flex shrink-0 aspect-square items-center justify-center overflow-hidden select-none transition-transform duration-300 [transition-timing-function:var(--ease-spring)]",
  {
    variants: {
      variant: {
        default: "bg-transparent [filter:drop-shadow(var(--squircle-shadow))]",
        framed: "rounded-3xl border border-border bg-card p-4 shadow-sm",
        matte: "rounded-2xl bg-foreground/95",
      },
      size: {
        sm: "h-36 w-36",
        md: "h-56 w-56",
        lg: "h-80 w-80",
        xl: "h-96 w-96",
        full: "h-full w-full",
      },
    },
    defaultVariants: { variant: "default", size: "lg" },
  },
);

const VERTEX_SHADER = `
attribute vec2 a_position;
void main() {
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `
precision highp float;

uniform vec2 u_resolution;
uniform float u_time;
uniform float u_dotScale;
uniform float u_dispersion;
uniform float u_bevel;
uniform float u_intensity;
uniform float u_matte;
uniform vec2 u_pointer;

const float TAU = 6.28318530718;
const float INV_SQRT2 = 0.70710678118;

void main() {
  vec2 uv = gl_FragCoord.xy / u_resolution.xy;
  vec2 p = (uv - 0.5) * 2.0;

  if (u_resolution.x > u_resolution.y) {
    p.x *= u_resolution.x / u_resolution.y;
  } else {
    p.y *= u_resolution.y / u_resolution.x;
  }

  vec2 boxHalf = vec2(0.92);
  float cornerRadius = 0.27;
  vec2 q = abs(p) - boxHalf + cornerRadius;
  float d = min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - cornerRadius;

  float px = 2.0 / min(u_resolution.x, u_resolution.y);
  float shapeMask = 1.0 - smoothstep(-px * 1.25, px * 1.25, d);
  float outerAlpha = u_matte > 0.5 ? 1.0 : shapeMask;

  if (outerAlpha <= 0.0001) {
    gl_FragColor = vec4(0.0);
    return;
  }

  vec2 gradD = normalize(sign(p) * pow(abs(p) + 0.0001, vec2(3.0)));
  float edgeDist = max(-d, 0.0);
  float vignette = smoothstep(0.0, 0.095, edgeDist) * shapeMask;
  float bevelZone = 1.0 - smoothstep(0.0, 0.30, edgeDist);
  float bevelPull = pow(bevelZone, 2.1) * 0.42 * u_bevel;

  // Three horizontal sweeps and one orbital tilt per five-second loop.
  float tau = TAU * fract(u_time / 5.0);
  float orbitAngle = tau + 0.73;
  vec2 pSample = p - u_pointer * 0.14;
  vec2 pRefract = pSample + gradD * bevelPull;
  float kx = 1.95;
  float ky = 0.42 + 1.62 * cos(orbitAngle);
  vec2 orbitPos = vec2(cos(orbitAngle - 0.35), sin(orbitAngle + 0.45)) * 0.55;
  float distOrbit = length(pRefract - orbitPos);
  float liquidWarp = 0.28 * sin(pRefract.x * 2.1 - pRefract.y * 1.6 + tau)
                   + 0.22 * exp(-distOrbit * distOrbit * 2.2);

  float basePhi = kx * pRefract.x + ky * pRefract.y + liquidWarp - 3.0 * tau + 0.72;
  float disp = (0.055 + 0.46 * pow(bevelZone, 1.5)) * u_dispersion;
  float radialDisp = dot(gradD, vec2(0.35, 0.65)) * 0.16 * bevelZone * u_dispersion;
  float phiR = basePhi + disp + radialDisp;
  float phiG = basePhi;
  float phiB = basePhi - disp - radialDisp;

  vec3 wave = 0.5 + 0.5 * cos(vec3(phiR, phiG, phiB));
  vec3 lum = pow(wave, vec3(2.35));
  vec3 spec = pow(wave, vec3(7.5)) * 0.20;
  vec3 energy = clamp((lum * 0.86 + spec) * u_intensity, 0.0, 1.15);

  vec2 g = vec2(
    (p.x - p.y) * INV_SQRT2,
    (p.x + p.y) * INV_SQRT2
  ) * u_dotScale;

  vec2 cell = fract(g) - 0.5;
  float aa = max(px * u_dotScale * 1.15, 0.045);
  float dR = length(cell - vec2(-0.105, -0.035));
  float dG = length(cell - vec2( 0.000,  0.055));
  float dB = length(cell - vec2( 0.105, -0.035));

  vec3 radii = mix(vec3(0.22), vec3(0.41), clamp(energy, 0.0, 1.0));
  vec3 dots = vec3(
    1.0 - smoothstep(radii.r - aa, radii.r + aa, dR),
    1.0 - smoothstep(radii.g - aa, radii.g + aa, dG),
    1.0 - smoothstep(radii.b - aa, radii.b + aa, dB)
  );
  vec3 interDotGlow = energy * 0.16;
  vec3 glassFloor = vec3(0.014, 0.015, 0.018) * smoothstep(0.0, 0.22, edgeDist);
  vec3 color = (dots * energy * 0.94 + interDotGlow + glassFloor) * vignette;
  color *= vec3(0.97, 0.98, 1.02);
  color = clamp(color, 0.0, 1.0);
  gl_FragColor = vec4(color * outerAlpha, outerAlpha);
}
`;

export interface HalftoneGlassSquircleProps
  extends
    React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof halftoneGlassSquircleVariants> {
  asChild?: boolean;
  speed?: number;
  dotScale?: number;
  dispersion?: number;
  bevel?: number;
  intensity?: number;
  paused?: boolean;
  interactive?: boolean;
  initialTime?: number;
}

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string,
) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

const HalftoneGlassSquircle = React.forwardRef<
  HTMLDivElement,
  HalftoneGlassSquircleProps
>(
  (
    {
      className,
      variant = "default",
      size = "lg",
      asChild = false,
      style,
      speed = 1,
      dotScale = 40,
      dispersion = 1,
      bevel = 1,
      intensity = 1,
      paused = false,
      interactive = false,
      initialTime = 0,
      children,
      onPointerMove,
      onPointerLeave,
      ...props
    },
    ref,
  ) => {
    const canvasRef = React.useRef<HTMLCanvasElement>(null);
    const targetPointer = React.useRef({ x: 0, y: 0 });
    const [fallback, setFallback] = React.useState(false);
    const params = {
      speed,
      dotScale,
      dispersion,
      bevel,
      intensity,
      paused,
      matte: variant === "matte" ? 1 : 0,
    };
    const paramsRef = React.useRef(params);
    paramsRef.current = params;
    const redraw = React.useRef<() => void>(undefined);

    React.useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const gl = canvas.getContext("webgl", {
        alpha: true,
        antialias: true,
        premultipliedAlpha: true,
        preserveDrawingBuffer: true,
      });
      if (!gl) return setFallback(true);
      const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
      const program = gl.createProgram();
      if (!vs || !fs || !program) {
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        gl.deleteProgram(program);
        return setFallback(true);
      }
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        gl.deleteProgram(program);
        return setFallback(true);
      }
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
        gl.STATIC_DRAW,
      );
      const pos = gl.getAttribLocation(program, "a_position");
      gl.enableVertexAttribArray(pos);
      gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
      gl.useProgram(program);
      const uniform = (name: string) => gl.getUniformLocation(program, name);
      const resolution = uniform("u_resolution"),
        time = uniform("u_time"),
        pointer = uniform("u_pointer");
      const dots = uniform("u_dotScale"),
        prism = uniform("u_dispersion"),
        rim = uniform("u_bevel");
      const light = uniform("u_intensity"),
        matte = uniform("u_matte");
      const motion = matchMedia("(prefers-reduced-motion: reduce)");
      let elapsed = initialTime;
      let last = 0;
      let frame = 0;
      let x = 0,
        y = 0;
      const draw = (now: number) => {
        const current = paramsRef.current;
        const play = !current.paused && !motion.matches;
        if (play && last)
          elapsed =
            (elapsed + Math.min((now - last) / 1000, 0.1) * current.speed) % 5;
        last = play ? now : 0;
        x += (targetPointer.current.x - x) * 0.08;
        y += (targetPointer.current.y - y) * 0.08;
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform2f(resolution, canvas.width, canvas.height);
        gl.uniform1f(time, elapsed);
        gl.uniform1f(dots, current.dotScale);
        gl.uniform1f(prism, current.dispersion);
        gl.uniform1f(rim, current.bevel);
        gl.uniform1f(light, current.intensity);
        gl.uniform1f(matte, current.matte);
        gl.uniform2f(pointer, x, y);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        if (play) frame = requestAnimationFrame(draw);
      };
      const refresh = () => {
        cancelAnimationFrame(frame);
        last = 0;
        draw(performance.now());
      };
      redraw.current = refresh;
      const syncSize = () => {
        const dpr = Math.min(devicePixelRatio || 1, 2);
        const rect = canvas.getBoundingClientRect();
        canvas.width = Math.max(1, Math.round(rect.width * dpr));
        canvas.height = Math.max(1, Math.round(rect.height * dpr));
        refresh();
      };
      const lost = () => {
        cancelAnimationFrame(frame);
        setFallback(true);
      };
      const observer = new ResizeObserver(syncSize);
      observer.observe(canvas);
      motion.addEventListener("change", refresh);
      canvas.addEventListener("webglcontextlost", lost);
      syncSize();
      return () => {
        cancelAnimationFrame(frame);
        redraw.current = undefined;
        observer.disconnect();
        motion.removeEventListener("change", refresh);
        canvas.removeEventListener("webglcontextlost", lost);
        gl.deleteBuffer(buffer);
        gl.deleteProgram(program);
      };
    }, [initialTime, fallback]);

    React.useEffect(() => {
      redraw.current?.();
    }, [paused, speed, dotScale, dispersion, bevel, intensity, variant]);

    const child =
      asChild && React.isValidElement<{ children?: React.ReactNode }>(children)
        ? children
        : null;
    const overlay = child ? child.props.children : children;
    const content = (
      <>
        {fallback ? (
          <LoaderCircle aria-hidden="true" className="animate-spin" />
        ) : (
          <canvas
            ref={canvasRef}
            aria-hidden="true"
            className="pointer-events-none block h-full w-full"
          />
        )}
        {overlay != null && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            {overlay}
          </div>
        )}
      </>
    );
    const Comp = child ? Slot : "div";
    return (
      <Comp
        ref={ref}
        className={cn(
          halftoneGlassSquircleVariants({ variant, size }),
          className,
        )}
        style={{ ...COMPONENT_THEME, ...style }}
        onPointerMove={(event) => {
          if (interactive) {
            const rect = event.currentTarget.getBoundingClientRect();
            targetPointer.current = {
              x:
                ((event.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1,
              y:
                1 - ((event.clientY - rect.top) / Math.max(rect.height, 1)) * 2,
            };
          }
          onPointerMove?.(event);
        }}
        onPointerLeave={(event) => {
          targetPointer.current = { x: 0, y: 0 };
          onPointerLeave?.(event);
        }}
        {...props}
      >
        {child ? React.cloneElement(child, {}, content) : content}
      </Comp>
    );
  },
);
HalftoneGlassSquircle.displayName = "HalftoneGlassSquircle";
export { HalftoneGlassSquircle, halftoneGlassSquircleVariants };

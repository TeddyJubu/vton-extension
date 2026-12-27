# Articulated garment research checkpoint

## Problem reproduced
The 31531e9 local AR lab tracked the generated person at ~30 fresh poses/s in the user's actual Chrome, but a flat two-triangle shirt was visibly pasted over the chest, leaving the shoulders uncovered. This is a visual defect, even though tracking latency passed. The intended result is **a better front-facing real-time preview**, not a claim of photorealistic try-on.

## Changes
- Derive front-shirt hem bounds and sleeve-wing profile from the alpha cutout. Reuse a 12×12 grid (169 vertices, 288 triangles); deform the torso by shoulder/hip geometry and the sleeves by confident upper-arm direction and cuff length. Blend wing motion into the torso; reduce articulation if a triangle would fold. Smooth pose anchors and hide the overlay for stale, uncertain or side-on torso geometry.
- Optional open-collar/crew-cutout or original texture. For the actual green camp-collar reference, remove central back-of-collar pixels to show the existing neck/undershirt, rather than pasting green across it. The neckline setting is explicit, not an automatic classifier.
- User adjustable width (default 95%), length, vertical position, opacity (now 100% default), optional debug skeleton (off by default), and foreground forearm geometry estimate. The latter does not infer depth; can be incorrect when arms are behind the body. GPU renderer adds conservative neutral-fabric shading hint, Canvas 2D keeps the same mesh but does not simulate this shading.
- Local uploaded videos now retain their final composited preview and release workers/media. Camera, explicit Stop, tab hiding and navigation never retain a camera frame. No external requests, recording, upload, permission widening, paid providers, or production UI changes.

## Verification
The same generated human photo and product packshot were rendered in fresh isolated Chromium profiles, at 100% opacity and landmarks off, using the original and updated experimental builds. The original green torso left gray collar/shoulders uncovered; the revised output aligns shoulders and open collar better, with some gray undershirt still visible near sleeves. A side-by-side result is saved privately for review (not published here). The entire visual output is from the app, not AI-generated replacements.

A deliberately narrow, exploratory pixel proxy on this one generated image: ROI x=23–77%, y=24.5–49% of 316×631 stage screenshot. Gray source pixels have RGB spread ≤20 and mean >58, <222; bright background ROI pixels min >225 and spread <20. Green output is G>R+8 and G>B+8. Old gray-region coverage 12,224/14,181 (86.20%); revised 13,672/14,181 (96.41%). Green overlap with bright background increased from 297/7,590 (3.91%) to 828/7,586 (10.91%): wider shirt is a trade-off, not a universal improvement. Weighted proxy (uncovered gray + 0.75 × bright-background overlap) 2179.75 → 1130, 48.16% lower. The settings were tuned on this same image, including a bounded 8-setting width/length/lift sweep. These are not annotated segmentation ground truth, independent holdout accuracy, or fabric-fit measurements.

Three matched alternating 60 FPS transformed-photo video runs per backend (same prior local fixture, fresh profiles, Three.js renderer, all HTTP blocked): [raw results](articulated-motion-results.json). CPU median accepted 2.607/s, zero under the 300ms freshness gate, p50 380.3ms. WebGPU median 58.695 fresh/s, display ~60.1 FPS, p50 7.2ms, p95 10.5ms. GPU mesh updated on 873 of 875 accepted frames across the three sessions; all 873 used nonzero articulation. All six sessions released to zero tensors. Prior flat lab median 58.51 fresh/s, 9.4ms; new workload maintains comparable draw/pose throughput on this M5, but timings are non-contemporaneous and not a controlled speedup claim against the old renderer. No real body motion benchmark in the 60 FPS clip; it is pan/zoom of the generated still. Separate controlled pose tests confirm elbow movement alters the sleeve without moving center torso, no triangle folds, mirror, invalid and width/length/lift checks. Synthetic landscape camera stream 32/32 valid, 31 articulated mesh updates, median 9.1ms; no actual hardware camera opened.

Typecheck; production and experimental builds; default output recursively byte-identical to prior baseline; 11 live-lab + 5 mesh unit tests passed, including lack of camera access on load, consent denial, late permission release, visibility release, unsupported GPU fallback, local final frame contains rendered garment, and zero tensors. No real-person fit demonstrated.

## Reproduce
```sh
npm run check
npm run build
npm run build -- --mode replay
node --test bench/shirt-mesh.test.mjs
VTON_LAB_MODEL=/path/model.png VTON_LAB_GARMENT=/path/shirt.png VTON_LAB_VIDEO=/path/motion30.mp4 node --test bench/live-lab.test.mjs
node bench/fit-visual.mjs /path/old-build .output/chrome-mv3-replay /path/model.png /path/shirt.png /tmp/vton-visual-comparison
node bench/live-motion.mjs /path/motion60.mp4 /path/shirt.png /tmp/vton-articulated-results.json 3
```

The research lab still supports only front-facing short-sleeve tops with usable flat product images. It cannot generate cloth folds, infer body size, synthesize skin formerly covered by clothing, or accurately resolve depth/occlusion. Next evaluate a licensed local human-parsing model (e.g. [Google MediaPipe Image Segmenter multiclass categories](https://developers.google.com/edge/mediapipe/solutions/vision/image_segmenter)) on an independent consented real-motion fixture and compare extra latency, occlusion and mask error before integration. For photorealistic still images, the existing fitting-room provider-backed image edit is a separate explicit paid workflow; it is not replaced with this prototype.

Final previous-replay regression: 11/11. The 16 lab/mesh tests were rerun after the foreground clip and local-video final-frame fixes; total 27/27 rerun, original production output still byte-identical (original 16 sidebar tests passed at 31531e9).

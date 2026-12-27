# Local live tracking lab (research, not production)

## Try it

Run `npm run check`, `npm run build -- --mode replay`. Load the unpacked `.output/chrome-mv3-replay` in Chrome, find its ID at `chrome://extensions`, then open `chrome-extension://EXTENSION_ID/live-lab.html`. The original `offline-replay.html` remains available. A normal `npm run build` excludes both labs and leaves the original fitting-room UI, providers, permissions, and behavior unchanged.

1. Choose a front-facing full-body person photograph or a local MP4/WebM clip, and a transparent PNG or white-background garment. JPEG/WebP are supported too. Images up to 25 MB, videos up to 100 MB. Edge-white removal is configurable by checkbox (on by default); turn it off if it removes white fabric.
2. Select WebGPU and Three.js WebGL2, then **Start photo/video test**. Pose confidence, current backend, refresh rate, source FPS and latency are visible above the preview. For photos, rate/FPS are deliberately blank; there is one inference. The garment is a coarse two-triangle warp anchored to shoulders and pelvis, not simulated cloth. Toggle landmarks or opacity to inspect alignment.
3. For live camera choose a garment and click **Start camera (video only)**, personally granting permission if prompted. Use a front-facing position, shoulders and hips visible. Click **Stop & release** to finish. The lab stops on hidden tab, navigation, camera disconnect, or video end. Permission and late-resolution races are handled. No microphone, recording, persistence, provider calls, new extension permissions, or media upload. No physical camera was accessed by automated tests.
4. For comparisons select CPU and/or Canvas 2D manually. CPU or unavailable hardware fallbacks report the actual backend. A stale (>300 ms) or uncertain torso hides the garment instead of showing a misleading placement.

## Engineering

- Bundled MoveNet Lightning and pinned TensorFlow.js worker: one active frame and one latest pending frame, automatic CPU fallback. A video frame callback submits actual decoded presentation frames, not repeated display redraws. The display is independent from capture/pose throughput. Rolling latency samples are bounded at 300, and the session maintains cumulative frame/pose counts.
- Input is aspect-preserving; remove the display's letterboxing before inference and map all 17 landmarks back to stage pixels. Confidence, in-bounds joints, convex quad, shoulder/hip geometry, and timestamp gates avoid rendering uncertain/sideways/crossed fits. A modest fixed torso/sleeve expansion and temporal smoothing are heuristic, not body measurements.
- Local garment texture: edge-connected near-white flood fill and tight crop; reused Three.js texture, geometry, material, alpha; Canvas 2D affine triangle fallback. Source video and pose overlay remain independent. All renderer/worker resources and media tracks release on stop; URL revoked. Device pixel ratio capped at 2 in experimental overlay.
- CSP limits the lab to extension-origin resources and local blob media; test harness blocks all external HTTP(S). Default production build did not change byte-for-byte from fd7bb9e.

## Evidence (Apple M5, Chromium 160.0.8195.19)

**Generated full-body photo + generated shirt:** both GPU/CPU detect a valid torso; the visual green garment is aligned on the torso but remains a flat overlay. First cold-start WebGPU photograph took about 1 second due startup/compile vs ~0.39s CPU; later isolated tests ranged 139–189ms GPU and 375–563ms CPU. These are not a matched stable cold-start experiment. Leave the existing still-photo production path unchanged.

**30 FPS, five-second local motion clip:** generated human image with synthetic zoom/pan (not a real person's motion). Final smoke test: 149 frames submitted, 147 accepted/fresh/valid, 29.43 fresh poses/s, 60.06 display FPS, 12.1ms median and 17.2ms p95 response, no errors; tensors zero after stop.

**60 FPS, five-second synthetic transformed-image clip:** three alternating CPU/WebGPU pairs, same clip, Three.js renderer, viewport and 320×640 stage, fresh Chromium profiles, all external network blocked. Raw session results: [live-motion-results.json](live-motion-results.json).

| Median of three sessions | CPU | WebGPU |
|---|---:|---:|
| Display FPS | 60.05 | 60.11 |
| Accepted poses/s | 2.40 | 58.51 |
| Fresh poses/s (≤300 ms age) | 0 | 58.51 |
| Pose response p50 | 386.8 ms | 9.4 ms |
| Pose response p95 | 429.2 ms | 13.8 ms |

Accepted throughput increased 24.4×, median latency decreased 97.6%. Across the three GPU runs, 876/893 delivered frames were accepted with fresh, confidence-gated valid torso poses; all six sessions released to zero tensors. CPU accepted 36 poses but all too stale for the live placement gate. No fallback or render errors. Actual source-frame rates can vary slightly with browser decoding. This is a synthetic, single-model/device workload; confidence and frame rate do not prove accuracy, comfort, fabric deformation, occlusion, or physical fit.

**Camera path:** a synthetic, landscape canvas-capture stream of the generated image (no actual camera) processed 32 valid torso poses out of 33 submitted. The short run included startup, and does not establish sustained real camera frame rate. Separate tests cover no access on load, audio false, denial, late permission response after Stop, visibility loss, track shutdown, CPU/Canvas fallback and zero tensors.

## Reproducibility

Use local, non-personal test assets. Do not publish or collect camera imagery. To reproduce the transformed image clips without using any real camera:

```sh
ffmpeg -loop 1 -i model.png -vf "scale=640:-1,zoompan=z='1.025+0.015*sin(on/38)':x='iw/2-iw/zoom/2+3*sin(on/32)':y='ih/2-ih/zoom/2':d=1:s=320x480:fps=60" -t 5 -an -pix_fmt yuv420p -c:v libx264 motion60.mp4
VTON_LAB_MODEL=/path/model.png VTON_LAB_GARMENT=/path/garment.png VTON_LAB_VIDEO=/path/motion30.mp4 node --test bench/live-lab.test.mjs
node bench/live-motion.mjs motion60.mp4 /path/garment.png /tmp/live-motion-results.json 3
```

Tests that depend on the generated media are explicitly skipped without those environment variables; the unit and manifest checks always run. The 30fps clip uses `fps=30` and divisors 19 and 16 instead of 38 and 32. Test Chromium must already be installed; no production browser profile or real camera is accessed.

**Next gate:** independently annotated, consented front-facing real video with changing body poses, turning, partial occlusion, varied lighting, different garments and sizes. Measure keypoint/torso error, confidence failures and false attachment, visual fit, sustained 10–15 minute stability, cross-device fallback. Then evaluate segmentation and a garment mesh with occlusion and fabric deformation before any production promotion. No claim of real-world fit or body measurements.

Final acceptance: 11 lab tests, 11 previous replay tests, 16 original sidebar tests (38/38); TypeScript and both builds pass; default output recursively byte-identical to fd7bb9e reference.

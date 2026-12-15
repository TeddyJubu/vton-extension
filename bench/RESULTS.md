# Side panel cold-start benchmark

`node bench.mjs` (see README). Medians. Each run is a fresh browser (true cold start) with 4× CPU throttle, the side panel at 380×820, and all HTTP blocked. "Ready" means the "Add your full-body photo" button exists.

| Metric | Browserbase baseline → after (7 + 7 runs) | Δ | Local interleaved A/B (9 + 9 runs) | Δ |
|---|---:|---:|---:|---:|
| Ready (ms) | 876 → 684 | −22% | 956 → 525 | −45% |
| First contentful paint (ms) | 716 → 516 | −28% | 668 → 228 | −66% |
| Script execution (ms) | 447 → 256 | −43% | 514 → 235 | −54% |
| Long tasks (ms) | 475 → 252 | −47% | 593 → 306 | −48% |
| JS heap after GC (MB) | 5.24 → 3.34 | −36% | 4.42 → 2.74 | −38% |
| Bytes loaded in first ~1 s (KB) | 1166 → 641 | −45% | 1166 → 641 | −45% |

Files: `baseline-browserbase.json`, `after-browserbase.json`, `ab-local.json`. Local runs were taken while the machine was under heavy outside load (load average ~120). An earlier, quieter local pair measured ready 534 → 178 ms (−67%).

Entry chunk: 962 KB → 358 KB; entry JS + CSS + HTML: 1084 → 462 KB (−57%). These now load only when needed: the Stylist sheet and GenUI tools, Settings, Wardrobe, Connect keys, confetti, the OpenUI renderer and zod schemas, motion and image-compare, the card options menu, and the UI-SDK agent bridge (at idle).

The Browserbase gain is smaller because its vCPU spends about 450 ms on non-script work (React render, style, layout) that splitting the JS does not remove. The script saving (−190 ms) carried over 1:1.

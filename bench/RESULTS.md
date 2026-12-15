# Side panel cold-start benchmark

`node bench.mjs` (see README). Medians; each run is a fresh browser (true cold start), 4× CPU throttle, side panel at 380×820, all HTTP blocked. "Ready" = the "Add your full-body photo" button exists.

| Metric | Local baseline | Local after | Δ | Browserbase baseline | Browserbase after | Δ |
|---|---:|---:|---:|---:|---:|---:|
| Ready (ms) | 534 | 178 | −67% | 876 | 684 | −22% |
| First contentful paint (ms) | 312 | 104 | −67% | 716 | 516 | −28% |
| Script execution (ms) | 283 | 98 | −65% | 447 | 256 | −43% |
| Long tasks (ms) | 384 | 58 | −85% | 475 | 252 | −47% |
| JS heap after GC (MB) | 4.42 | 2.74 | −38% | 5.24 | 3.34 | −36% |
| Bytes loaded in first ~1 s (KB) | 1166 | 641 | −45% | 1166 | 641 | −45% |
| Entry JS + CSS + HTML (KB) | 1084 | 462 | −57% | | | |

Entry chunk: 962 KB → 358 KB. Now deferred until needed: Stylist sheet + GenUI tools, Settings, Wardrobe, Connect keys, confetti, OpenUI renderer + zod, motion + image-compare, card options menu, UI-SDK agent bridge (loads at idle).

Browserbase gains are smaller because its vCPU spends ~450 ms in non-script work (React render, style, layout) that the JS split does not remove; the script saving (−190 ms) carried over 1:1.

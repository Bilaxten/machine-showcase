#!/usr/bin/env bash
# Test entry point: ./t fast | ./t full | ./t list
set -euo pipefail
cd "$(dirname "$0")"
cmd="${1:-list}"
case "$cmd" in
  fast)
    # <= 60 s: type check, production build (prints bundle size), browser smoke with screenshots, sales page smoke (overview/), scroll story smoke (story/)
    npx tsc --noEmit
    npm run build --silent
    node scripts/smoke.mjs
    node scripts/smoke-landing.mjs
    node scripts/smoke-product2.mjs
    node scripts/smoke-switch.mjs
    node scripts/smoke-lite.mjs
    node scripts/smoke-light.mjs
    node scripts/smoke-scroll.mjs
    ;;
  full)
    # fast + Lighthouse mobile run (LCP, TTI, total transfer)
    "$0" fast
    node scripts/lighthouse.mjs
    ;;
  list)
    echo "fast  tsc --noEmit, vite build (+ size report, 250 kB JS budget), Playwright smoke of the product switch (background prefetch, poster-first switch from the cache), Playwright smoke of the lite proxy first open (lite model first on a throttled link, invisible swap to the full model, no loading text, Inspect and Save PNG early), Playwright smoke of the light tier for weak phone GPUs (who gets it, no full model, triangle budget, section, X-ray, card, late change on a slow device), Playwright smoke of the second product (?product=pump-set: loads clean, explode, card, dimensions, #cfg=), Playwright smoke (intro, tour, hotspot callout, explode framing, x-ray, shortcuts, About, sheet, TR, deep link; screenshots in test-results/), Playwright smoke of the scroll story (story/: progress to scene state both ways, no scroll-jacking, reduced motion, no WebGL, embed messages)"
    echo "full  fast + every card of both products held open (list, dot, arrow, link; desktop and phone) + Lighthouse mobile (LCP, TTI, total transfer)"
    ;;
  *)
    echo "usage: ./t fast|full|list" >&2; exit 2 ;;
esac

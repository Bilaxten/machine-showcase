# Showroom

[![Live demo](https://img.shields.io/badge/live%20demo-bilaxten.art%2Fshowroom-2a8c5a)](https://bilaxten.art/showroom/) [![License: MIT](https://img.shields.io/badge/license-MIT-lightgrey)](LICENSE)

An interactive 3D product showcase for a machine, in the browser: orbit, explode, x-ray, airflow, guided tour. One JSON file and one model per product.

**Live demo: https://bilaxten.art/showroom/**

![High-bypass turbofan in the viewer: x-ray view with the airflow layer, parts list, hotspots and controls](docs/media/hero.png)

The sample product is a high-bypass turbofan. Vite + TypeScript + three.js, no framework. Desktop gets collapsible side panels; phones get one draggable tabbed bottom sheet. Everything product-specific lives in `public/products/<id>/product.json` plus the model file. Swapping the product means a new GLB and a new JSON, no code change. The default product is the turbofan (`public/products/turbofan/`); a procedural planetary gearbox (`?product=placeholder`, built in code from primitives) stays as a second product that exercises every feature.

## Features

| | |
|---|---|
| **Orbit and zoom.** Drag to rotate, scroll or pinch to zoom, right-drag or two fingers to pan. The camera frames the model's exact bounding box for any aspect ratio. | ![Orbit and zoom](docs/media/orbit.gif) |
| **Exploded view.** The slider (or `E`) moves every part along its own axis, staggered, and back again. | ![Exploded view driven by the slider](docs/media/explode.gif) |
| **View modes.** A three-way control: Normal, X-ray (housing fades to a ghost) and Casing off; `V` cycles it. X-ray carries the "See through the casing" tip (the separate See inside button is gone; Airflow stays its own toggle). | ![Normal, X-ray and Casing off](docs/media/views.gif) |
| **Information points.** Numbered hotspots open a card, fly the camera to the part and follow it when it moves. | ![A hotspot opening its card](docs/media/hotspot.gif) |
| **Guided tour.** One entry (`T`): the story chapter "How thrust is made" first, then the parts, in one bar (Prev / "3 of 7 · Compressor" / Next / End); camera glide, explode amount and view mode per step; any drag pauses it into free mode. | ![The guided tour](docs/media/tour.gif) |

Also: an airflow layer (illustration along computed paths, not a simulation), part animation, an About modal, EN/TR, and every state in the URL hash as a shareable link.

### On a phone

![Phone: viewer and information sheet, 390 x 844](docs/media/phone.png)

The pictures above are captured from the running build with `?film=1` (hover labels and the model-credit line off; the credit is under Credits and in the About modal). Model: "Roll Royce Trent XWB Engine" by hakai315, CC BY 4.0, modified.

## Run

```sh
npm install
npm run dev          # local dev server
npm run build        # type check, production build, prints bundle size
npm run preview      # serve dist/
./t fast             # tsc + build (250 kB JS budget) + browser smoke test (screenshots in test-results/)
npm run og           # re-render public/og.png (Open Graph still, v2 look, Turkish copy) from the built site, then: python scripts/og-shrink.py (370 kB -> 70 kB)
./t full             # fast + Lighthouse mobile (LCP, TTI, total transfer)
./t list
BROWSER=firefox SMOKE_ONLY=desktop node scripts/smoke.mjs   # desktop checks in Playwright Firefox (the engine of Zen); run `npm run build` first
```

`BASE_PATH=/some/sub-path/ npm run build` builds for a sub-path (default `./`, which works anywhere).
Pick a product with `?product=<id>`; the default is in `public/products/index.json`.

## Using the site

A loader with a real progress bar hands over to an intro (the site is the product: headline, value line, the sample product, and one **Inspect** button; no tour starts by itself). The tour walks the information points in order: camera glide, explode amount and x-ray per step, a counter ("2 / 6"), previous/next, arrow keys and a progress line. Any drag or scroll on the model pauses it into free mode and offers **Resume**.

| Key | Action |
|---|---|
| `E` | explode / assemble (the Explode all / Assemble button beside the slider plays the same full motion) |
| `V` | cycle the view: Normal, X-ray, Casing off |
| `A` | airflow layer on / off |
| `Space` | play / pause part motion |
| `R` | reset view |
| `T` | start the guided tour (story chapter, then the parts); while it runs: end it |
| `Left` `Right` | previous / next tour step |
| `?` | help popover (controls, keys, mouse, touch; each section is its own `<section data-help>` in `index.html`, delete one to drop it) |
| `Shift` + drag, right-drag | pan (two fingers on a phone); the target stays inside the model's bounds |
| `Esc` | close popover, About, tour, callout or sheet |

Clicking a part that the pointer has highlighted on the model focuses its category (the same as the category's row in the parts list); double-click focuses the part itself. The accent is a two-tone dark green: `--accent` `#2a8c5a` (line tone: hotspot dots, leader lines, outline, underlines, focus rings, accent text) and `--accent-fill` `#145234` (fill tone: tour progress, slider fill, loader bar; `--accent-ink` `#f4f7f5` for text on it). The airflow data colours (cool blue, hot orange) are separate and unchanged. The highlight is an accent tint plus a constant-width outline on the part, with everything else dimmed to 40 %: no glow, no post pass. The language switch (also on the intro screen) fades the text out and back in around the swap.

The camera frames the model's exact bounding box for any aspect ratio and for the space the UI leaves free, refits while parts explode, and keeps every part far enough away that none can fill the screen.

## URL hash

`#hotspot=<id>&explode=60&view=casingoff&airflow=1&tour=3&lang=tr` restores a hotspot, the view mode, the airflow layer, an explode amount (0-100), a tour step (1-based) and the language. The hash updates as you use the page, so any state is a shareable link.

**Film mode** (for screen recordings): `?film=1` hides the model-credit corner line (the licence stays in About and here) and switches off hover highlight and hover labels on parts, clicks work as usual; add `&noautoexplode=1` so opening a hotspot does not explode or assemble the model by itself (an explicit `explode=` in the hash still applies).

## product.json

Text fields (`L` below) are either a string or `{ "en": "...", "tr": "..." }`. Vectors are `[x, y, z]` in model units.

| Field | Meaning |
|---|---|
| `brand` | `{ "name": string }`. Maker name, shown above the product name and on the loader. |
| `title`, `tagline` | `L`. Product name and the one-line value statement shown on the intro. |
| `model` | `{ "src": "model.glb" }` (relative to the product folder) or `{ "procedural": "placeholder-gearbox" }`. |
| `credit` | `{ "text": L, "url"?: string, "title"?, "author"?, "license"?: { name, url }, "modified"?: L }`. With `title`, `author` and `license` the header shows `"<title>" by <author> · <licence>` (TR `"<title>" — <author> · <licence>`) under the title, the title linked to `url` and the licence to its page; with only `author` and `license` it shows "Model by <author> · <licence>" and the About modal the full credit with the source link and the modified note; always fill in author and licence. |
| `camera` | `position`, `target`, `fov?`, `minDistance?`, `maxDistance?`. Start view. |
| `explode` | `{ "duration"?: s, "stagger"?: s }`. Defaults 1.4 s and 0.06 s per order step. |
| `parts[]` | `id`, `node` (glTF node name), `name` L, `ghost?` (true for housing-like parts: faded in x-ray), `casing?` (true for the outer casing: removed completely in the "casing off" view; inner shells that give a part its shape are not casing), `explode?`: `{ "axis": vec, "distance": units, "order": n }`. Parts move along `axis` by `distance`, staggered by `order` (lowest first; reassembly keeps the same order). The node origin is the pivot, so set pivots in the DCC tool. |
| `hotspots[]` | `id`, `part`, `anchor?` (point in the part's local space, default: centre of its bounding box) or `worldAnchor?` (fixed point), `title` L, `body` L, `view?` `{ position, target }` camera view, authored for the assembled model, `explode?` (0-100, set when opened from a dot or the parts list), `viewMode?` (`normal`, `xray` or `casingoff` when it opens; the older `ghost` boolean still works), `children?` (part ids listed as indented sub-items under this hotspot's category in the parts list; parts that no hotspot or category lists appear as plain items). The numbers on the dots and in the parts list are the array order. The view follows the part when it explodes and backs off until the part fits; at explode > 35 % the whole stack is framed instead. |
| `categories[]` | Optional `{ id, n, name L, hotspot }`: the numbered rows of the parts list in order. A part joins one with `category: n`; clicking the row opens `hotspot`. Without `categories` the hotspots are the rows and `children` the sub-items. |
| `tour[]` | Optional steps `{ hotspot, explode?, viewMode?, highlight?, time?, then? }` (`ghost` is still read); default is every hotspot in order. `highlight` lists the part ids to light, `time` scales the part animations for the step, `then` `{ delay?, explode?, spool?, time? }` is a second beat a moment after the camera has arrived (slide the parts out, switch the spool colours on). |
| part view fields | `fade` `{ xray?, casingoff? }` (opacity in that view, overrides `ghost` / `casing`), `tint` (hex a shell takes on in x-ray and casing off), `spool` (`lp` blue, `hp` orange, `static` for the spool colour overlay), `overlayFade` (opacity of a static part while the overlay is on), `unlisted` (kept out of the parts list). |
| `start` | How the viewer opens on Inspect (and under a deep link, before the link's own keys): `{ "view"?: "normal" \| "xray" \| "casingoff", "play"?: bool }`. Explode always starts at 0 and the tour off; the airflow layer follows `airflow.default`; the language is the one chosen on the intro. The URL hash only stores a view or airflow state that differs from this start state. |
| `flow` | Optional: what the Airflow / Water flow toggle (button, `A`, `#airflow=1`, legend) shows. `{ "kind": "air" \| "water", "label"?: L, "colors"?, "legend"?, "speedBy"? }`. `air` draws `airflow` (below); `water` builds streamlines through a pump from the loaded model (`src/waterFlow.ts`: it needs parts `suction_flange` and `discharge_flange`, and measures the shaft height, impeller position and scale from them): in Normal only outside the casing (the pipe stubs at the flanges), in X-ray and Casing off through the impeller and volute too, hidden while exploded. `colors` `{ suction, discharge }`, `legend` swatches (`Suction / Discharge`), `speedBy` `{ option, factors }` scales the speed by the picked configurator choice (the motor size) and the Run toggle stops it. |
| `airflow` | Optional airflow overlay (the Airflow button, `A`, `#airflow=1`; lazy-loaded on first use). `colors` (named hex), `streams[]` (`id`, `rings` x `perRing` lines, `stations` `[x, innerRadius, outerRadius, swirl?]` along +X, colour `ramp` `[x, colour]`, `overlay` (draw over parts in x-ray / casing off), `follow` `[x, part]` so lines stretch with an exploded model, `speed`, `pace` `[x, factor]` local flow speed along the engine: dashes stretch and run faster where it is above 1), `plume` (hot jet: radius profile, `hot` / `cool` colours, `alpha`, `follow`, `haze` radius and strength), `steps[]` (per hotspot: `emphasis` per stream id and `plume`, `focus` x range that stays bright; applied for any opened information point) and `legend[]` (colour + label). Tour steps can set `airflow: true`. It is an illustration along computed paths, not a simulation, with no afterburner (this is a civil high-bypass engine): thin lines with light travelling along them, a soft hot core jet and a faint heat haze. The haze (a small copy of the frame, drawn back distorted) is off on coarse-pointer or software GPUs and with reduced motion; a frame-time guard drops the haze first and then lines. Without `airflow` the button is not shown. |
| `about` | Optional content of the About modal's sample section: `what`, `how` as L, `performance[]` rows `{ label, value? or live: "triangles" \| "firstRender" }`, `stack[]` strings. |
| `animations[]` | `id`, `node` (any node, parts or their children), `type` `rotate` or `translate`, `axis`, `speed` (rad/s; for translate the oscillation speed), `amount?` (translate amplitude). All run together from the "Run motion" button. |
| `configurator` | Optional options a visitor can pick (motor size, baseplate, paint): see "Configurator data" under the second product. |
| `dimensions.items[].basis` | `real` (default: a figure of the real machine, official source required) or `model` (the nominal size of the 3D model, `source` points at the product's own page). |
| `specs[]` | Legacy and ignored: the specifications panel was removed. |

Hotspots dim to 35 % when the model hides them and close their callout after half a second of being hidden (not during the tour). The X-ray view (V) fades `ghost` parts to 20 % opacity (depth write off); "casing off" (C, or `#view=casingoff`) fades the `casing` parts out and hides them. The two views are exclusive. Faded or hidden parts no longer hide hotspots. Hotspot dots and leader lines of spinning parts (a rotate animation on the part node) stay fixed while it spins and still follow the part when it explodes. The open callout always sits above the dots; a dot that would show through it is hidden.

UI strings (buttons, panel headings) live in `src/i18n.ts`.

## Add a product

1. Optimise the raw model: `node scripts/optimize-model.mjs raw.glb my-product` (writes `public/products/my-product/model.glb`, prints sizes and the node names).
2. Copy `public/products/placeholder/product.json` to `public/products/my-product/product.json`, set `model.src` to `model.glb`, and fill in parts, hotspots, animations using the node names printed above.
3. `?product=my-product` to view it, or set `default` in `public/products/index.json`.

Model prep rules: name every explodable part as its own node, put pivots on the explode/rotation axis, keep the housing as separate nodes so it can be ghosted.

## The turbofan model

`public/products/turbofan/model.glb` is generated from code after the proportions of a public Sketchfab model (credit under the product title, in the About modal and in `product.json`) and published pictures of the Trent XWB: 22 fan blades, three shafts, 20 fuel nozzles, walls with real thickness.

```sh
node scripts/model/make-turbofan.mjs      # model.glb + engine-geometry.json
node scripts/make-lite.mjs turbofan       # model-lite.glb, from the same definition with fewer steps
node scripts/build-ar.mjs turbofan        # the AR files, plain materials, fan 3.00 m
```

- `scripts/model/turbofan/engine.mjs` is the definition: one list of parts, walls (a line and a thickness), blade rows, pipes. `kit.mjs` holds the shapes, `materials.mjs` the colours of the full and the light model, `document.mjs` writes the file.
- A piece that stands n times round the axis is stored once (`extras.rings` on the node, or the vertex attribute `_RING`); `src/rings.ts` makes the copies at load, `scripts/model/rings.mjs` does the same for the tools.
- The coloured faces of the cutaway travel as outlines (`extras.cuts` on the part node) and are built by `src/look/cut.ts`: blue low pressure, teal intermediate, gold high pressure, brick red static walls.
- Surfaces (paint, brushed metal, perforated lining, heat colours) are computed in `src/look/surface.ts`, loaded with the full model; the light model carries plain numbers and vertex colours instead.

- Nothing in `src/look` may block the page: `applyLook` stays under 100 ms at 4x CPU slowdown (marks `sc:look-start`, `sc:look-end`). What takes longer is measured at build time, like the pump's corner shade: `scripts/model/pump-shade.mjs` writes `src/look/pump-shade.json` (27 kB on the way, loaded only with the pump) through `scripts/make-lite.mjs`.
- Parts dimmed round an open card draw only their front faces (`Rig.settleSides`): GPU culling only, no other shader.

Engine space: axis along +X through the origin (inlet at -X), radius = sqrt(y^2 + z^2); every part group node sits at the origin, so rotating a group about X spins it on the axis, and explode moves it along X.

## Second product: centrifugal pump set (`?product=pump-set`)

`public/products/pump-set/` is a generic end-suction centrifugal pump driven by an electric motor on a baseplate: 15 parts, explode, x-ray (the casing, the bracket and the guard fade), casing off, information cards, a guided tour, a story, dimension lines and a configuration. The turbofan stays the default product; the pump set opens with `?product=pump-set` (the existing product.json path, no engine change was needed for that). A product switcher and a live configurator UI now sit on top of it.

**Switcher.** `public/products/index.json` lists the products (`{default, products:[{id,title,short}]}`); the switcher shows only with two or more. In the viewer the title is plain text (the page heading) and the same chips as on the intro sit under it, the current product marked (up to 3 products, every size including a portrait phone, one tap switches); from 4 products on, and on a phone held sideways, a bordered "Change product" button beside the title opens a short menu instead (the Parts / Configure panel steps down while it is open); intro: chips under the sample product name. A switch is a fast reload to `?product=<id>` (the default product leaves the param out, so old links keep working) that keeps the language and the view mode; it is not a soft in-page swap. Environment tabs exist only for products that define environments.

**Configurator.** A "Parts | Configure" tab pair in the left panel (desktop, iPad) and a Configure tab of the bottom sheet (phone, only for a configurable product) offers a segmented choice per option (Motor, Base, Finish). A change swaps the nodes live (`Rig.swapPart`), keeping camera, explode state and selection, updates the dimensions and the `cfg` hash (defaults omitted; old `#cfg=` links restore), shows a one-line summary and puts the summary and code into the quote request ("Request a quote for this setup" at the foot of the pane; the header and the part card say "Request a quote"; "Reset" returns to the default). The IEC frame note shows on a phone too. Choices may carry `short` names and a `dimensions` override.

**Per-product labels.** `product.json` `ui` (engineBtn, engineControls, play, pause, storyTitle, storyInvite, introLine, seeInsideTip, aboutWhat; each en/tr) replaces the turbofan-only wording.

**Model and licence.** The model is original work: `scripts/model/build-pump-set.mjs` generates it from code (metres, +Y up, shaft along +X at 0.30 m, floor at y = 0, one node per part) and `node scripts/optimize-model.mjs <raw.glb> pump-set` welds, meshopt-compresses and webp-compresses it. The look is PBR: clear-coated semi-gloss paint (default a sober dark blue; green and grey are configurator options), cast iron, machined steel, bronze, black rubber, an alpha-tested perforated coupling guard and a generic nameplate; every edge is chamfered so highlights catch. The three small textures (a tileable bump map, the guard perforation, the nameplate) are generated by the script itself, no image files are stored. The baseplate is a fabricated channel-steel frame with decks, grout holes, anchor lugs and rubber feet. Explode runs along the shaft axis: the baseplate stays, the motor goes back, coupling and guard lift a little, bearing bracket, cover, shaft, impeller and casing go forward in order, the flanges go out along the pipe axes. It is not based on a third-party model or on a specific manufacturer's product, and it is released under the project licence (MIT); the credit ("Procedurally generated model · MIT", also in Turkish) is the free-text `credit.text` in `product.json` (header line, About) and here. No third-party asset ships with it. A search for a downloadable model with a commercial-use licence and separable parts found none that could be used (single fused meshes, no licence, non-commercial licence, an account or a bulk-download gate); the comparison is in the research notes (`machine-showcase-assets/v2-research/product2/candidates.md`).

```sh
node scripts/model/build-pump-set.mjs <raw-out.glb>
node scripts/optimize-model.mjs <raw-out.glb> pump-set
node scripts/validate-product.mjs pump-set     # product.json against the GLB: nodes, variants, materials
node scripts/model/inspect-glb.mjs public/products/pump-set/model.glb
node scripts/product2-shots.mjs <outDir>       # desktop and phone shots, every option, console errors
node scripts/pump-art-shots.mjs <outDir> [--before <dir>]   # art-pass shots, turbofan next to the pump, contact sheet
node scripts/smoke-product2.mjs                # part of ./t fast
```

Copy rule: the texts describe the machine type in general terms and state no performance figures. The only numbers are counted or measured in the model itself (vanes, bolts, the model's nominal size, `basis: "model"` on a dimension).

### Configurator data

`product.json` `configurator` (types `ConfiguratorDef` in `src/types.ts`, code `src/app/configurator.ts`) describes the options a visitor can pick. This is the data layer only; the picker UI is phase 2.

```jsonc
"configurator": {
  "note": { "en": "...", "tr": "..." },
  "options": [
    { "id": "motor", "code": "m", "label": {...}, "default": "m2",
      "choices": [
        { "id": "m1", "code": "1", "label": {...}, "detail": {...},
          "nodes": { "motor": "motor__m1", "fan_cover": "fan_cover__m1", "terminal_box": "terminal_box__m1" } }, ... ] },
    { "id": "base", "code": "b", "default": "b1", "choices": [ { "id": "b2", "code": "2", "nodes": { "base_frame": "base_frame__b2" } }, ... ] },
    { "id": "finish", "code": "f", "default": "blue", "target": "paint_blue",
      "choices": [ { "id": "green", "code": "2", "label": {...}, "color": "#1d7a4e", "variant": "finish-green" }, ... ] }
  ]
}
```

| Field | Meaning |
|---|---|
| option `id`, `code`, `label`, `default` | `code` is one lowercase letter (unique), `default` a choice id. |
| choice `id`, `code`, `label`, `detail?` | `code` is one character `a-z` or `0-9` (unique inside the option). `label` and `detail` are `{ en, tr }`, ready for a picker. |
| choice `nodes` | Mesh swap: part id to glTF node name. The part follows the picked node, the nodes of the other choices are removed from the scene. Each variant is a real node in the GLB (`motor__m1`, `fan_cover__m1`, `base_frame__b2`, ...), so explode, bounds, cards and camera framing only ever see the chosen configuration. |
| option `target`, choice `color`, `variant` | Paint: the glTF material `target` (`paint_blue`, the material every paint primitive uses) is recoloured with `color`. The GLB also carries the same finishes as standard `KHR_materials_variants` (`finish-blue`, `finish-green`, `finish-grey`), named by `variant`, so any glTF viewer (and Blender) can switch them. `validate-product.mjs` checks every node, material and variant name against the GLB. |

The options of the pump set: motor size (5.5 / 7.5 / 11 kW, IEC frames 132S / 132M / 160M, 4-pole; each frame has its own body, fan cover and terminal box), baseplate (open steel baseplate or skid with a drip tray) and paint (blue, green, grey). 3 x 2 x 3 = 18 configurations. The option labels are illustrative, not a catalogue or a price list.

**Configuration code** (URL hash `#cfg=`): each option contributes its code letter and the choice code, in option order, `m3b2f2` = 11 kW motor, skid, green. Options at their default are left out (`#cfg=m3` is a 11 kW motor with the default baseplate and paint) and the default configuration has no `cfg` at all. `parseConfig` ignores unknown pairs, so a stale link opens the default. `url.ts` keeps `cfg` in the hash while the viewer is used, so the configuration is part of every shared link.

API for a picker (`src/app/configurator.ts`): `parseConfig(def, code)` returns the choice id per option, `configCode(def, choices, full?)` the code, `applyConfiguration(root, product, code)` applies it (called once in `main.ts` after the model loads and before the rig is built; the result is `app.config = { choices, code }`). Changing a choice later: write the new `#cfg=` and reload the page (the nodes of the other choices are removed at load). A live switch is possible but needs the rig and the parts list rebuilt, which is the phase 2 decision.

## Optimise script

`scripts/optimize-model.mjs <raw.glb> <product-id> [options]` uses gltf-transform: dedup, weld, prune, optional simplify, texture resize and WebP, then Meshopt (or Draco) compression. It keeps the node hierarchy. Options: `--simplify 0.5` (keep a fraction of triangles), `--simplify-map rules.json` (per-mesh ratio and error by mesh-name regex; unmatched meshes stay untouched), `--compress meshopt|draco|none`, `--texture-size 2048`, `--texture-format webp|ktx2|none` (ktx2 needs `toktx` from KTX-Software), `--out file`.

## Information cards, specs and the control dock

- **Card** (`src/app/cards.ts`, `src/hotspots.ts`): on desktop it is docked at the right edge, the framing keeps the model out of that strip; on phones it is the sheet's Info tab (the sheet, with its tabs, is at most about 35 % of the window height). Arrows in the card and the left / right keys step through the information points (wrapping around; during the tour they step the tour).
- **`specs`** in `product.json`: `{ key, value, unit?, source, hotspot? }`. `hotspot` puts the line on that card only. Every line needs a `source` URL (the build fails without one). The turbofan only states what is counted in its own model (`scripts/model/turbofan/engine.mjs`: 22 fan blades, 36 outlet guide vanes, 36 high-pressure turbine blades); it is a generic model, so there are no thrust, bypass-ratio or speed figures.
- **`cta`**: `{ label, href }`. An `http(s)` href opens in a new tab, `mailto:` opens the mail client. An href that starts with `#` (the demo setting) opens an inline note instead: in a real deployment the button goes to the manufacturer's sales contact set here.
- **Copy link**: copies the page address with the URL hash state (open point, explode, view, language).
- **Dock buttons**: a module adds its button to the control bar with `app.dock.add({ id, icon, label: { en, tr }, key?, order?, onClick })` (`src/app/dock.ts`). `icon` is the inner markup of a 24x24 stroke icon. Built-in buttons sit at order 10-50 (Play, View, Airflow, Reset, Tour); the default 100 puts yours after them. On phones the dock shows icons only, 44 px each, and scrolls sideways beyond about seven buttons. Install the module after the `app.cards = installCards(app)` line in `src/main.ts`; `app.dock.setPressed(id, on)` and `setHidden(id, hidden)` drive the state.

## Showroom v2

The `showroomv2` branch builds on v1 (same art direction: dark grey studio, one green accent, no glow or bloom, the credit as one small line in the corner) and is published as a separate target (`TARGET=showroomv2 scripts/publish-site.sh`); v1 stays as it is.

New in v2:

- **Story chapter** ("How thrust is made", the first stop of the guided tour; there is no separate Story button): six timed beats (fan, bypass, compressor, combustor, turbine, exhaust) with camera, explode amount, view mode, section cut and operating regime per step. It opens under a wing, flies in to the engine and returns to the studio; Next after the last beat goes on to the parts (Prev comes back); Esc, a drag or End ends the tour and restores what the visitor had. `#tour=0` is the story chapter, `#tour=N` the N-th part.
- **Operating regimes** (Idle, Cruise, Takeoff) scale fan and spool rotation, airflow speed (idle 0.3, cruise 1.5, takeoff 4.2, easing between them; the core runs 1.3x the bypass and speeds up through the nozzle; the streaks lengthen with speed) and density, and tint the hot section only at Takeoff. Factors, not figures: the model is generic, so no rpm or thrust numbers are shown.
- **Slice** (section cut): a slider moves a clipping plane along the engine axis through the model, the airflow layer and the explode view (`#section=55`).
- **Studio and hangar environments**: studio lighting made in code (`src/studioEnv.ts`, nothing downloaded), satin metal materials and a real shadow from the key light; the header control (centred on the viewport in the middle of the header row; `H`, a dock button on phones) switches between Studio and Hangar (`#env=hangar`; an older `#env=wing` link opens the hangar). The **Hangar** hangs the engine under an aircraft wing (a swept, tapered wing section with slat and flap panel lines, a pylon whose foot follows the nacelle, flap-track fairings; `src/app/hangar-parts/wing.ts`) in a corner of a maintenance hangar: polished epoxy floor with painted bay lines, hatch strips and pools of light, a back wall with a large door onto dim daylight (and, very faint, a parked aircraft nose), roof trusses and luminaires falling off into darkness, and a 1.8 m worker in a hard hat for scale. Static low-poly airport ground equipment fills it quietly (`src/app/hangar-parts/ground*.ts`, four draw calls, about 24k triangles, no animation): parked airliners, a stairs truck, fuel bowser and tug on the apron beyond the door, and in clusters along the walls a stairs unit, docking stand, baggage train, power unit, engine stand, roller tool cabinets, tool boxes and a pegboard tool wall, all dark and matte so the engine stays the subject. The room is procedural (canvas textures and merged primitives, `src/app/hangar.ts`); the worker is the Factory's (`public/env/factory-worker.glb`, loaded by `src/app/hangar-parts/figure.ts` for both rooms; CC BY 4.0, credited below and in `product.json` `credit.environment`: the corner line while the Hangar is up, About and the saved PNG). Both are fetched, built hidden and their shaders compiled in the background once the first frame has faded in (idle slots, small steps; skipped on `saveData` / 2g and in an embed without the environment tool, then it loads on the click), so Hangar switches at once (about 310 kB in all). In a room the camera keeps to a measured range (`src/app/hangar-parts/range.ts`: hangar 210 degrees of turning, factory 130; tilt and distance follow the wing, the lamps and the walls) with a soft edge, so nothing has to be hidden to see a closed machine; `scripts/room-range.mjs` measures it. Only explode takes the wing and pylon away (the parts move through them): a floor stand with a saddle per heavy part fades in instead and rides along with the parts (`src/app/hangar-parts/cradle.ts`, `stand.posts`); without its cowls the engine hangs from two mounts under the pylon (`stand.hangers`). The room, the worker and a contact shadow stay in every view. `node scripts/measure-hangar.mjs` times click-to-visible with network and CPU throttling. `product.json` lists it under `environments` (`hangar`: label, `poses.hangarWide`, `stand.mounts` (samples of the nacelle's outer radius the pylon foot follows), optional `metresPerUnit`); a product without it shows no Hangar button. The pump set has the same control with **Studio / Factory** (`#env=factory`, key `F`, labels Factory / Fabrika): a quiet pump room (`src/app/factory.ts`, `src/app/factory-parts/`) with a polished epoxy floor and a worn keep-clear line, a concrete plinth under the baseplate, a block-and-steel-cladding wall with a band of dim windows, a far tank, the set's dressing (`factory-parts/dressing.ts`: a dark standby pump on its own plinth in the second bay with pipe stubs, a common discharge header along the back wall with gate and butterfly valves, a Y-strainer, gauges and brackets, a motor control centre with a cable tray, a workbench with a wheeled tool cabinet and a wall board of hanging tool silhouettes, a trench into a railed sump, an extinguisher, a hose reel, drums and a chain hoist on a monorail; static, vertex-coloured, three more draw calls, about 55k triangles in all, the phones leave out the smallest items) and a 1.8 m worker figure in a hard hat (`public/env/factory-worker.glb`, ~117 kB, baked from a CC BY scan by `scripts/bake-worker.mjs`), all fading to near-black in a fog of its own (injected into its own materials only, like the hangar's). The pipework meets the pump's real flanges: `environments[].factory.ports` in `product.json` (flange face, bolt circle, size) is read from the model (`scripts/model/build-pump-set.mjs`) and checked against the GLB bounds by `scripts/smoke-product2.mjs`; the suction line leaves through a long bend into the floor, the discharge line (flanged gate valve with handwheel, a pressure gauge on a tee, one pipe support) runs back to the wall, and a flexible conduit drops from the motor's terminal box to a floor box. The conduit follows the motor size and the anchor shanks the baseplate type (live, through the Configure panel or `#cfg=`); the pipework gives way only while the pump is exploded, together with its shade on the floor; the worker always stays. It is a lazy chunk (about 14 kB gzip) preloaded in idle slots like the hangar, so the switch makes no request. Props: four of the hangar props file's Poly Haven CC0 models (credits in `public/env/README.txt`); the worker is credited below and in `product.json` `credit.environment` (shown in the corner line while the Factory is up, and in About); everything else is procedural. `node scripts/shoot-factory.mjs <dir>` shoots Studio vs Factory at desktop, iPad and phone and builds the contact sheet.
- **UI refinement** (`src/ui2.css`, `src/i18n2.ts`, `src/app/quote.ts`, `src/app/viewmode.ts`, `src/app/credit.ts`):
  - *Request a quote*: one filled accent button in the header (desktop and iPad; in the sheet and the card on a phone). It opens a short note that carries the product, the selected part and the view link (hash state). A real `cta.href` (`mailto:` gets subject and body, an http link gets `product`, `part`, `view` query parameters) is pre-filled the same way; `#` stays a demo note. No backend.
  - *Phone*: a selection (hotspot tap, model tap, list row) opens the bottom sheet to a peek of about a third of the window (name, two lines, the request button; the handle or a drag takes it to full, a flick down closes it) and hides the other hotspots. The dock has five labelled buttons (Explode, View, Tour, Dims, More); Explode and View swap the row in place (a full-width 0-100 % scrub, a three-way view control, each with Done); More holds the rest and the language. The header shows the quote request (short word), Share and Help & about (About is the first item of that menu); Embed is in Share. The part card shows name, two lines and the request; the figures and sources sit under "Technical details". Share is a bottom sheet without a QR code (the QR stays on desktop). Hotspot dots are kept off the screen edges.
  - *Labels*: navigation, tabs and control labels use the sans face at 13 px or more (4.5:1 or better); mono stays on numbers and codes. Hotspots show their name on hover and keyboard focus (`data-name`) with a visible focus ring; the parts-list rows are native buttons in the tab order.
  - *Help* branches on `(pointer: coarse)`: touch gestures first, mouse-only rows hidden. The bottom hint ("Drag to rotate · Tap a numbered point", one line) fades after 3 s or the first drag or zoom and stays away (`localStorage` `showroom.hint.done`). The one-time "See inside" pulse is remembered the same way (`showroom.inside.pulsed`).
- **Dimensions** (`src/app/dimensions.ts`: button, key and state; `src/app/dimensionLines.ts`: the lines, fetched once the full model is in or at the first press; `M`, `#dims=1`): engineering-style dimension lines (extension lines, arrowheads, a label at mid-span) drawn in screen space over the model. They come from `dimensions` in `product.json`: per dimension two anchor points in the model's scene space plus an offset for the line, and the REAL machine's figure with an official source URL and the quoted passage (the build accepts only rolls-royce.com or easa.europa.eu). The 3D model is generic and not built to the Trent XWB scale, so each line spans the matching model feature and states the real value (overall length 4.483 m / 176.5 in, fan diameter 3.00 m / 118 in; EASA TCDS E.111); a caption says so and links the source. Off by default; labels slide along their line to stay clear of the dots, panels and each other; the lines fade out while the model is exploded and during the story. The toggle is a labelled button in the main bar (Dimensions; "Dims" on a phone, `M`); labels are in metres (inches in the tooltip) and avoid the dots, panels and each other; in an embed, `tools=dims` adds it.
- **Phone layout**: one 44 px dock row, docked information cards with previous / next, model facts counted in the 3D model, an optional call to action, copy link.
- **Dock**: all controls live in the control bar; the engine row (regimes and section, `G`) expands above it like the phone explode slider, so there is no floating card.

- **Embed mode and configurator**: `?embed=1` (or `#embed=1`) gives a chrome-light viewer for an iframe: no title block, parts list, sheet, intro, hotspot dots or hints; a compact icon bar; works from 375 x 600 up. The model credit line stays (CC BY 4.0). Parameters (query or hash, the hash wins; unknown or invalid values are ignored, only checked values ever reach the DOM or CSS): `lang=en|tr`, `accent=<hex>` (3 or 6 digits, `#` optional), `env=studio|hangar|factory`, `airflow=0|1`, `view=normal|xray|casingoff`, `tools=<csv of explode,play,view,airflow,reset,tour,env,engine,story,dims,png,ar,lang,about,help>` (default `explode,view,airflow,reset,tour,png`), `story=1` (start the story), `bg=transparent`. The header's Embed / Göm button opens a configurator (lazy chunk) with a live preview iframe and a copy-ready `<iframe>` snippet (`src/app/embed.ts`, `embedConfig.ts`).
- **Save view as PNG** (`P`; a header button, a bar tool in an embed): draws one frame and downloads the canvas at its device resolution as `turbofan-<open point or view>.png`, on the studio gradient (transparent in a `bg=transparent` embed), with the model's CC BY credit line (title, author, licence, "modified") drawn into the bottom-left corner. `src/app/snapshot.ts`.

Product data: `product.json` schema v1 adds optional `story`, `regimes`, `specs`, `cta`, `environments`, `dimensions` and `camera.phoneYaw`; `npm run build` validates it (`scripts/validate-product.mjs`).

Numbers and units are data, formatted per language (`src/format.ts`, `Intl.NumberFormat`): a spec or dimension `value` is a number, a text, a `{ en, tr }` text or a quantity, `{ "n": 374.5, "dp": 1, "unit": "kN", "alt": { "n": 84200, "unit": "lbf" } }` (ratio: `{ "ratio": [9.6, 1], "dp": 1 }`), which reads "374.5 kN (84,200 lbf)" in English and "374,5 kN (84.200 lbf)" in Turkish. A spec may carry a `note` (short line under it, used for the IP / HP / LP expansions). A part may list `hideWhenExploded` mesh names: the model's ring of balls at the fan hub has nothing to hold it once the hub opens, so that mesh fades out as soon as the engine is exploded.

About figures cannot drift: the JavaScript, model and first-visit sizes are written at every build to `dist/build-stats.json` (`scripts/build-stats.mjs`, a Vite plugin, so the publish script gets it too) and read by the About dialog when it opens (`about.performance[].stat`); the model geometry is counted from the loaded model (`live: "geometry"`); the per-frame triangle count is live and explained under the table. Only the load times are typed in (measured on a date, in `about.performanceNote`). The story invitation takes its length from the sum of the step durations. The request-info button (a `#` link in the sample) opens a short customer-facing note; point `cta.href` at a real contact URL or `mailto:` and it opens that instead.

Measured on the merged build (Windows PC, RTX 3060, headless Chromium with GPU, DPR 1; commands in `scripts/`):

| | v1 (main) | v2 |
|---|---|---|
| Initial JavaScript, gzip | 180.5 kB | about 195 kB at the content package (budget 250 kB; the exact figure of each build is in About and `dist/build-stats.json`) |
| Frame time, vsync and frame limiter off (`scripts/perf-frames.mjs`), x-ray with airflow | 1.5 ms | 1.6-1.7 ms |
| Engine height at home on an iPhone 13 (`scripts/measure-phone.mjs`) | 23 % of the screen | 37 % |

Story, environment, the hangar (built when first chosen) and the story player are lazy chunks. The 3-second frame average above is a cost per frame on this machine, not a frame rate on other hardware.

## AR ("see it in your space")

On a phone or tablet that can do it, an AR button (header, icon only; in an embed it is in the bar and off by default, `tools=ar`) opens a small choice, **Real scale · 8.3 m** or **Tabletop · 50 cm** (`src/app/ar.ts`). iOS hands the chosen USDZ to AR Quick Look; Android runs an in-page WebXR session (below). Quick Look lets the visitor pinch-scale on top of the preset (no `allowsContentScaling=0`); the WebXR session keeps the true scale and a tap moves the model. Nothing AR-related is fetched on a visit: the iOS links are only built, the WebXR chunk loads when the visitor touches the button, the GLB after the tap. No button on desktop, in Android WebViews or in Firefox. Cost to the first visit: about 1 kB gzip of JavaScript (the WebXR module is a separate lazy chunk).

- **iOS** (Safari, `relList.supports('ar')`): AR Quick Look. Each option is its own `<a rel="ar" href="engine.usdz"><img></a>` (the documented pattern: Apple, "Previewing a Model with AR Quick Look").
- **Android** (Chrome, not a WebView): in-page WebXR, `src/app/xr.ts`, a lazy chunk with the bundled three (the site's CSP blocks CDN imports). The button is created hidden and shown only after `navigator.xr.isSessionSupported('immersive-ar')` resolves true; on false or an exception it is removed, so there is no half-working button. A tap on a size calls `requestSession('immersive-ar', { requiredFeatures: ['hit-test'], optionalFeatures: ['dom-overlay', 'light-estimation'], domOverlay })` first (inside the tap's user activation), then loads that size's GLB. A reticle follows the hit test; the model is placed on the first floor hit that holds for 3 frames (a few misses are forgiven, because hits are sparse in a dim room; planes whose normal does not point up are ignored), stands with the bottom of its box on the floor, at 1 unit = 1 m, with its long axis turned toward the camera; a tap (XR `select`) moves it to the reticle. Lighting: a small studio environment, a hemisphere and a sun, replaced by the device's light estimate when it gives one; a soft blob shadow sits under the model. The DOM overlay has a 44 px close button and a one-line hint ("Point at the floor and move slowly", after placement "Tap to move"). The main viewer's renderer is borrowed for the session and its loop is paused (`src/app/arState.ts`); on `end` the pixel ratio, clear colour and canvas size are restored (the XR scene has its own camera, so the viewer's camera and focus are never touched). The reference space is `local` (`renderer.xr.setReferenceSpaceType('local')`): three asks for `local-floor` by default, and phones such as the Samsung A32 refuse it with NotSupportedError. A denied permission or a failed start shows a short TR/EN message in the toast and leaves the page as it was. The Scene Viewer intent was removed: on the test phone Scene Viewer closes about 100 ms after it opens, even for Google's sample model (Google app 17.68+ regression, arcore-android-sdk issues 1795, 1797, 1752). In a cross-origin iframe the embedding page needs `allow="xr-spatial-tracking"`. The AR GLBs stay plain glTF 2.0 (no extension), which is what the WebXR path loads too.
- **Files** (`public/products/turbofan/ar/`, listed in the `ar` block of `product.json`: `sizes[]` with `usdz`, `glb`, `lengthM`, `label`, optional `triangles`, and a `note` shown in About): `engine.usdz` + `engine-ar.glb` (8.28 m: the engine with its nacelle at the scale that gives the fan its certified 3.00 m, EASA TCDS E.111) and `engine-50cm.usdz` + `engine-ar-50cm.glb` (0.5 m). +Y up, 1 unit = 1 m, centred, standing on a light two-cradle transport stand whose underside is y = 0 (on the floor, or on the table). The model is generic, which is why About says so. The CC BY credit is in the GLB `asset.copyright` and in the USDZ as user properties on the root prim.
- **Build** (offline; the output is committed): `node scripts/build-ar.mjs [product]` reads `model.glb` (decodes meshopt), takes the plain version of the turbofan (`scripts/model/ar-turbofan.mjs`, at most 10 materials with the stand), bakes the node transforms, simplifies to the budget, scales to each `lengthM`, adds the stand and writes the GLBs with gltf-transform; the USDZ step runs `scripts/model/ar-usdz.py` in headless Blender (`$BLENDER`, default `C:\Users\ugury\Tools\blender-5.3.1\blender.exe`; `--no-usdz` skips it). The build (`prebuild`, `scripts/validate-product.mjs`) accepts an optional `ar` block and checks its paths exist; a product without `ar` shows no button.
- **Checks**: `blender -b --factory-startup --python scripts/model/ar-check.py -- <file.glb|file.usdz> <out.png> [cube edge m]` opens an asset again, prints its size, floor and materials (Y up and 1 m units survive the USDZ round trip) and renders it next to a reference cube (1.8 m, or 0.18 m for the tabletop one). `npx gltf-validator <glb>` reports 0 errors, warnings, infos and hints. `SMOKE_ONLY=ar node scripts/smoke.mjs`: the files, emulated iPhone, iPad, Pixel, WebView and Firefox user agents, the iOS links, Android with a stubbed `navigator.xr` (supported / not supported / throws: the button appears only on yes, the options have no intent links, a refused session shows the toast), no AR request before a tap, embed and configurator.
- **Only a real phone can confirm**: that Quick Look opens the files at the stated size, and on Android the whole WebXR session (the camera permission prompt, placement on a real floor, the look of the metals under the estimated light, the close button and the return to the viewer), and AR inside a cross-origin iframe (embed). The WebXR path was run on a Samsung A32 (Chrome); screenshots are kept with the research files, not in this repo.

## Polish pass (v2-polish)

No new features; the finished-product details. The copy-ready embed snippet carries `allow="xr-spatial-tracking; fullscreen"` (the configurator says why under the code: fullscreen for the viewer, xr-spatial-tracking so AR can run inside the frame). Share tags: title, description, Open Graph and Twitter text and image (1200 x 630 render), `og:locale`, `html lang` all follow the language switch; `canonical`, `og:url` and the image URLs are made absolute by `scripts/publish-site.sh`; `apple-touch-icon.png`, `theme-color`, a `noscript` message. A lost WebGL context shows the failure panel with a Reload button after a 2.5 s grace period. Every control has `touch-action: manipulation` (no double-tap zoom). On phones Save PNG is also in the sheet's Info tab. The studio exposure is 0.9 so the nacelle no longer clips to white. `scripts/polish2-shots.mjs <dir> [desktop|ipad|phone]` renders the review screenshot set; `scripts/smoke-polish.mjs` holds the checks (`SMOKE_ONLY=polish`).

## Lite proxy (first open)

A cold open shows a live model after the first ~120 kB instead of after the whole model. `scripts/make-lite.mjs` (runs in `prebuild` and `predev`) writes `public/products/<id>/model-lite.glb` from each `model.glb`: the same node names, hierarchy and transforms (explode groups, variant nodes, animation nodes, part nodes), meshes simplified to about a tenth of the triangles with meshopt (`Permissive` + `Prune`, tiny meshes untouched, 12-bit positions), textures cut to 384 px WebP. The source hash is stored in the lite file itself (`extras.liteOf`), so it is rebuilt only when `model.glb` or the script's `SETTINGS` change (`--force` rebuilds). Commit the lite files with the model. The build bakes `l` / `lv` (file, hash) into the speed manifest next to `m` / `v`, and the page fetches `model-lite.glb?v=<hash>` with high priority at the first parse, in parallel with the full model.

- **Runtime** (`src/loader.ts`, `src/app/lod.ts`): every visit starts on the proxy, also a warm one and one on a fast link, where both files arrive together: the time to the first frame is spent on reading the full model and compiling its surfaces, not on its download (Firefox: 3.9 s against 1.4 s). Only a proxy still missing 400 ms after the full model is given up. The whole viewer (rig, hotspots, parts, cards, dock, Inspect) is built on the proxy; when the full model is decoded, its materials are prepared by the same code as the proxy's (`Rig.prepare`), compiled with `renderer.compileAsync` (one shader per frame in a browser without parallel compiling, or the page would stand still for seconds), and all parts are swapped in one task (`Rig.swapParts`, the configurator's swap): explode amount, view mode, selection, highlight and spin carry over, no new shader program is needed, the camera is never touched. Nothing is shown about it: no text, spinner or bar.
- **What waits for the full model:** Save PNG (`app.lod.whenFull`). Everything else works on the proxy and keeps working across the swap. The soft-switch peer reports ready only after its own swap.
- **Data Saver / 2g:** the proxy is fetched first and the full model starts only after it (the proxy gets the whole link); both are still fetched, since the viewer needs the full model for close-ups. **Embeds** use the same path.
- **Adding a product:** `npm run build` makes its lite file; check the sizes it prints (target 80 to 130 kB over the wire) and that the silhouette holds (`node scripts/smoke-lite.mjs` also runs the swap).

## Light tier (weak phone GPUs)

The finished look (surface code, clear coat, 0.4 M triangles) is too much for small phone GPUs such as the Mali-G52 MC2. They get the same viewer with cheaper drawing; phones that can afford it, tablets and desktops are not touched.

- **Who gets it** (`index.html`, `tier`; decided once, after the first paint and before any model byte is requested, so nothing changes under the visitor): `?gpu=light` or `?gpu=full` forces it; then what this device measured on an earlier visit (`localStorage` `sc-gpu`, 14 days); then, on touch devices that are not Apple's, the GPU's name (Mali-4xx/T/G3x/G51/G52/small G57/G71/G72, Adreno up to 61x and 70x, PowerVR Rogue and BX) or 2 GB of memory. The result is `<html data-gpu>` and `__showcase.gpu`. The scroll story always uses the full look.
- **Found out late** (`src/app/loop.ts`, `src/app/lod.ts` `lighten`): a touch device with another name that stays slower than 24 fps for five seconds after the resolution step gets the light tier while it runs, through the same part swap as the proxy, never while a finger is down, the camera flies or the machine opens. It is remembered.
- **What it draws:** the turbofan keeps `model-lite.glb` (76,000 triangles; the full model is never downloaded), the pump set gets `model-mid.glb` (45,000 triangles, from the same script as the lite file, `mid` in `scripts/model/lite-pump-set.mjs`). `src/look/light.ts` shortens three.js' lighting for every lit material on the page, rooms included, draws the cowl's lines once into a texture with the full surface's own code, leaves `discard` out of the shader while there is no section, draws solid parts before the room (its floor is then not shaded behind the machine), draws ghosts one-sided and colours the section (`src/look/engine-cuts.json`, written by `scripts/make-lite.mjs`). `Stage.lightShadow` quarters the shadow map and its blur.
- **Test:** `node scripts/smoke-light.mjs`.

## Merged build (speed + flow + factory)

How the three v2 branches (speed, flow, factory) fit together; each keeps its own notes above.

- **Water flow in the Factory.** In Studio the pump's water runs through the faint ghost stubs (`flow.stubs`). In the Factory the ghost stubs go (`layer.setStubs({ ghost: false, suction, discharge })`, applied by `src/app/environment.ts` whenever the factory becomes the target, restored with `setStubs(null)` when it is left) and the streamlines run along the real pipes: `buildPipework` (`factory-parts/pipework.ts`) returns the centre lines of the suction line (floor collar, long bend, flange face) and the discharge line (flange face, riser through the valve, bend, run to the wall); `Factory.flowPaths` adds the plinth height to put them in model space. The suction list ends at the flange face, the discharge list starts there (`waterFlow.ts` reverses the suction one and uses the points as authored, dense in the bends). While the water shows, the pipes turn see-through (Normal ~0.38, no depth write, so the lines are not hidden by them), stay as faint ghosts in X-ray and Casing off (>= 0.2) and go with the rest of the stand when exploded; the worker keeps the stand rules. Switching Studio / Factory re-routes the lines live.
- **Soft switch with environments.** The peer state carries the environment. The product that is shown keeps it only when it lists it (hangar to hangar); otherwise it opens in its own default, the Studio (turbofan in the Hangar to the pump: Studio; pump in the Factory to the turbofan: Studio, the turbofan leaves the Hangar). `enter()` sets it instantly before the copy is shown, so the first visible frame is the right room; a copy whose wanted room is not built yet is not shown (the switch falls back to the reload, which carries `env=` in the hash and ignores a room the product lacks). A paused copy never writes the address; the environment's `env=` is mirrored to the top page like the rest of the hash.
- **Lite proxy and the lazy room.** The factory, the worker and the pipework are built only after the lite to full swap (`environment.preload()` waits for `lod.whenFull`), so their compile never shares frames with the swap. A room asked for earlier is built at once on the proxy's bounds (the proxy keeps the silhouette within 3 mm on the pump), so nothing sits mis-scaled on the model.
- **Explode steps measure nothing.** `Rig` measures each part once per configuration at rest (box, way, outside points; `restOf`, thinned in the background by `warmFit`) and every step only moves these; the camera fits read the moved boxes and points. The way back has another part order than the way out (`rig.reverse`), so anything kept per explode amount needs both in its key.
- **Budget.** Initial JS stays under 250 kB gzip (the build prints it).

## Performance notes

- Renderer pixel ratio is capped at 2 (1.25 on touch devices and weak machines: 4 cores or fewer, 4 GB or less).
- The page paints an instant loader with a real progress bar (product.json, then GLB download progress). `index.html` starts `index.json`, `product.json` and the model download before the scripts have arrived; the loader closes on the first rendered frame, all shaders are compiled during load, and the casing keeps one material variant so x-ray and casing off never recompile.
- Initial JavaScript is about 195 kB gzip in v2 (budget 250 kB, enforced by `npm run build`; `dist/build-stats.json` has the current figure).
- One timing token (`--dur`, 0.3 s) and one easing (in-out cubic) drive all UI motion; `prefers-reduced-motion` turns camera flights, explode and reveals into cuts and short fades and stops the intro rotation.
- GLTFLoader and Meshopt are dynamic imports. Draco and KTX2 are imported (decoders copied to `public/vendor/` at build) only when the GLB's extension list asks for them, so the Meshopt-only sample never downloads them.
- Mobile first load (v2): the product name is painted by the inline script in `index.html` as soon as `product.json` arrives, and the model download starts only after the browser reports that paint (a timer covers hidden tabs), so the first paint never competes with the 1.1 MB model. The small `environment` chunk is fetched in parallel with the model, not after it. `node scripts/load-profile.mjs` replays a phone on Slow 4G with a 4x slower CPU and prints FCP and the time until the model is drawn; `node scripts/load-shots.mjs <dir> <tag>` saves settled-view screenshots for before/after checks.
- `npm run build` lists the initial-load and lazy files with raw and gzip sizes.

### Measured (11 Dec 2026)

Method: headless Chromium with GPU (Windows PC, NVIDIA RTX 3060, Direct3D 11), cache off, network emulated through the DevTools protocol at 10 Mbps down, 5 Mbps up, 40 ms round trip, median of 3 runs, the production build served with brotli. "Ready" is `body[data-state=ready]`: the model is drawn and the intro is usable. The loader (logo and a real progress bar) is on screen from the first paint.

| Profile | First contentful paint | Largest contentful paint | Ready (model drawn, usable) |
|---|---|---|---|
| 10 Mbps, desktop 1440x900 | 1.0 s | 2.0 s | 1.9 s |
| 10 Mbps, simulated phone (390x844, pixel ratio 3, CPU 4x slower) | 1.9 s | 2.1 s | 3.0 s |

The first load is under 5 seconds on a medium-speed connection (10 Mbps). A first visit transfers about 1.8 MB in 25 requests (scripts and fonts about 0.45 MB, the 0.2 MB lite model and the 1.16 MB full model; the other product's files are not part of it). The other product is fetched, and its hidden copy built, only after the visitor's first input (tap, key, wheel) or after the page has sat untouched for 10 s, so the switch stays one frame plus the fade once that copy is ready (about 4 to 6 s after the first input on the measured desktop and phone profiles). The model files start one frame after the first screen is painted, so the poster, the name and the page's own scripts have the link to themselves. The numbers on the live site are in the Deployment section. `./t full` runs Lighthouse; `LH_RUNS=3 node scripts/lighthouse.mjs` prints the median of three runs, `LH_DIST=<dir>` measures another build, `LH_JSON=<prefix>` keeps the reports for `node scripts/lighthouse-detail.mjs`. Lighthouse's simulated throttling takes every request that finished before the observed LCP and replays it at Slow 4G speed, so a request fired before the first paint counts toward LCP and TTI: keep the heavy files after it. The first run after a fresh Chrome start is always slower (cold shader and disk caches); compare medians.

## Deployment

Serve the model compressed. A Meshopt GLB still shrinks by about 45 % with brotli (1.18 MB raw, 0.65 MB brotli; measured on the sample), which is about 3 s on a slow mobile connection. Many hosts compress text types automatically but not `model/gltf-binary`, so check it on the real host and, if needed, add `.glb` to the compressed types or ship pre-compressed `.glb.br` files with `Content-Encoding: br` (and `Content-Type: model/gltf-binary`). Verify:

```
curl -sI -H 'Accept-Encoding: br, gzip' https://YOUR-HOST/products/turbofan/model.glb | grep -i -E 'content-encoding|content-length|content-type'
```

`content-encoding: br` (or `gzip`) must appear, and `content-length` should be well below 1.2 MB. Give the hashed `/assets/*` files a long cache lifetime (`Cache-Control: public, max-age=31536000, immutable`). `scripts/publish-site.sh` builds with `BASE_PATH=/showroom/` and publishes the result to the live site (see below); any static host works the same way.

## Live

https://bilaxten.art/showroom/ (static build, served by Vercel). `scripts/publish-site.sh` copies a `BASE_PATH=/showroom/` build into the `showroom/` folder of the bilaxten.art site repository and checks that the live page matches.

## How this was made (AI workflow)

Built by one person working with Claude Code. I made the product and design calls; AI agents did most of the implementation, testing and video production, and every step was checked before it shipped.

**How the work was split**
- One lead Claude Code session planned the work, kept the decision log and reviewed results. It did not edit code itself.
- Each piece of work (camera, phone layout, tour, release, README media) went to a fresh agent with a short written brief and its own git worktree and branch. Finished agents were retired, not reused, so their context stayed small.
- Hard calls (camera framing, a capture that hung, the review of each video cut) went to a stronger reasoning model. Routine edits went to a faster one.

**Checks before anything shipped**
- `t fast`: type check, production build and a Playwright smoke run of 187 checks (orbit, explode, hotspots, tour, view modes, language switch, hash links, phone layout).
- Load time measured on a throttled 10 Mbps connection and with Lighthouse; the numbers are in [Performance notes](#performance-notes).
- Tested by hand on a real mid-range Android phone (Samsung A32) in Chrome and Firefox; the bugs found there were fixed and re-tested on the live URL.
- Publishing is one script (`scripts/publish-site.sh`), followed by a check that the live files match the build.

**The 30-second video**
- Every shot is the real site, recorded frame by frame from a headless browser with a scripted cursor and camera, then composed in HTML/CSS and encoded on the GPU. There is no screen recording and no AI-generated footage.
- After each cut, automatic checks looked for black or frozen frames, single-frame pops, captions that do not stay on screen long enough to read, UI leaving the frame, and audio loudness and clipping.
- After each cut, a separate AI critic that had not seen how the video was made watched only the finished file and scored it against a written rubric. Its fix list went into the next cut. Eight cuts were scored, from 6.2 up to around 7 out of 10; the final cut was approved by me.
- The Turkish version is the same edit, re-recorded from the site's Turkish interface, with the same timing.

**Changing the product is a data edit**
Titles, part descriptions, camera views, tour steps and both languages live in `public/products/turbofan/product.json`. A client revision such as "rename this part" or "add a tour step" is one edit to that file, with no code change.

## Credits

- three.js (MIT), gltf-transform (MIT), Vite (MIT).
- Inter (running text), Barlow Condensed (titles) and JetBrains Mono (labels, part numbers, values), all SIL Open Font License 1.1, bundled in `src/fonts/` (latin and latin-ext subsets, which include the Turkish letters).
- The placeholder gearbox is generated in code and released under the project licence.
- Pump set model: original work generated by `scripts/model/build-pump-set.mjs`, MIT (the project licence); no third-party asset.
- Turbofan Hangar and pump set Factory scenes: the scale figure is "Construction Worker" by katelaruine (https://sketchfab.com/3d-models/construction-worker-9075b0deb11b40bca7f5ce8a8e7b63cb), CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/), modified (one frame posed, rig dropped, recoloured, optimized); the background props are Poly Haven, CC0 (see `public/env/README.txt`).
- Turbofan model: "Roll Royce Trent XWB Engine" by hakai315 (https://sketchfab.com/hakai315), CC BY 4.0, modified (own rebuild after the proportions of that model).

## Sales page (`overview/`)

A short bilingual (TR/EN) product page for machine manufacturers, served at `<base>overview/` (published: https://bilaxten.art/showroomv2/overview/). It is a second Vite page (`overview/index.html`, `overview/landing.css`, `overview/landing.ts`, see `build.rollupOptions.input` in `vite.config.ts`) and imports no three.js: the hero shows a poster and starts the real viewer (`?embed=1` in an iframe) only when the visitor presses **Launch live demo**. The URL is `overview/` and not `product/` because the data folder is already `products/`. The viewer's About panel links to it ("About this product").

- Screenshots in `public/overview/img/` come from the real build: `npm run build && node scripts/landing-shots.mjs` (the AR shot fakes only the WebXR capability check, so the real AR chooser shows).
- The contact in the **Request a demo** mailto is the address bilaxten.art already shows (`MAIL` in `overview/landing.ts`); the subject is pre-filled per language.
- The numbers (about 1 MB, 1 to 2 s) are the measurements on the live site with the conditions in the small print; change them only after measuring again.
- `scripts/landing-review.mjs <dir>` writes full-page shots at 1440, 820 and 390 plus a sheet; `scripts/smoke-landing.mjs` (part of `./t fast`) checks no console errors, no viewer/three.js request before the click, the mailto subject and the language toggle.
- `scripts/publish-site.sh` sets the absolute og:url, og:image and canonical for both pages.

## Scroll story (`story/`)

A page that tells the product as you scroll: whole, then taken apart, then the air (turbofan) or the water (pump set). Served at `<base>story/` (`?product=turbofan|pump-set`, `?lang=tr`). The entry is `story/index.html` -> `src/story/main.ts`; the scene (`src/story/scene.ts`) reuses the app's Stage, loader, lite proxy, Rig and flow layers. The arc of each product is data in `src/story/arc.ts`; the panel text is read from `product.json` and the i18n tables, with a few short connecting lines in `src/story/text.ts` (EN and TR).

- Native scrolling only: the scene reads the scroll progress and eases toward it (frame-rate independent damping). Nothing calls `preventDefault` on wheel or touch, the viewer's orbit controls are disposed, the canvas is `touch-action: pan-y`; a horizontal drag turns the machine up to 26 degrees and it springs back.
- The scene renders only while something changes (easing, flow, drag) and not while the canvas is off screen or the tab is hidden.
- `prefers-reduced-motion`: each panel is a still state (no easing, no flow animation). Without WebGL the poster and the text panels remain.
- Size: story page JS up to the first frame is about 209 kB gzip; the main app's initial JS grew by about 0.8 kB (shared chunks).

**Embedding.** An iframe with `?embed=1&mode=scroll` inside a tall section, plus a ~0.9 kB host script that posts the scroll progress. `storyEmbedSnippet({ url, product, lang, heightVh })` in `src/story/embedSnippet.ts` returns the HTML string (for the embed configurator to offer); `story/embed-demo.html` shows it working. The iframe accepts only `{ type: 'showroom-scroll', progress }` from its parent window with a finite number in [0, 1] and drops everything else (`src/story/messages.ts`).

- `scripts/smoke-scroll.mjs` (in `./t fast`; `SMOKE_BROWSER=firefox|webkit` for the other engines) checks the above. `scripts/story-sheet.mjs <dir>` writes the contact sheet and `scripts/story-clip.mjs <dir>` records the scroll clips.

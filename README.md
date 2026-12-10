# machine-showcase

A browser 3D product showcase for a machine: orbit and zoom, information hotspots, exploded view, part animation, ghost housing, EN/TR. Vite + TypeScript + three.js, no framework.

Everything product-specific lives in `public/products/<id>/product.json` plus the model file. Swapping the product means a new GLB and a new JSON, no code change. Until the real model is chosen, a procedural planetary gearbox (built in code from primitives) stands in and exercises every feature.

## Run

```sh
npm install
npm run dev          # local dev server
npm run build        # type check, production build, prints bundle size
npm run preview      # serve dist/
./t fast             # tsc + build + browser smoke test (screenshots in test-results/)
./t full             # fast + Lighthouse mobile (LCP, TTI, total transfer)
./t list
```

`BASE_PATH=/some/sub-path/ npm run build` builds for a sub-path (default `./`, which works anywhere).
Pick a product with `?product=<id>`; the default is in `public/products/index.json`.

## URL hash

`#hotspot=<id>&explode=60&lang=tr` restores a hotspot, an explode amount (0-100) and the language. The hash updates as you use the page, so any state is a shareable link.

## product.json

Text fields (`L` below) are either a string or `{ "en": "...", "tr": "..." }`. Vectors are `[x, y, z]` in model units.

| Field | Meaning |
|---|---|
| `title`, `tagline` | `L`. Header text. |
| `model` | `{ "src": "model.glb" }` (relative to the product folder) or `{ "procedural": "placeholder-gearbox" }`. |
| `credit` | `{ "text": L, "url"?: string }`. Shown in the footer; always fill in author and licence. |
| `camera` | `position`, `target`, `fov?`, `minDistance?`, `maxDistance?`. Start view. |
| `explode` | `{ "duration"?: s, "stagger"?: s }`. Defaults 1.4 s and 0.06 s per order step. |
| `parts[]` | `id`, `node` (glTF node name), `name` L, `ghost?` (true for housing-like parts), `explode?`: `{ "axis": vec, "distance": units, "order": n }`. Parts move along `axis` by `distance`, staggered by `order` (lowest first; reassembly keeps the same order). The node origin is the pivot, so set pivots in the DCC tool. |
| `hotspots[]` | `id`, `part`, `anchor?` (point in the part's local space, default: centre of its bounding box) or `worldAnchor?` (fixed point), `title` L, `body` L, `view?` `{ position, target }` camera flown to on click, `explode?` (0-100, set when opened). Anchors follow their part when it explodes. |
| `animations[]` | `id`, `node` (any node, parts or their children), `type` `rotate` or `translate`, `axis`, `speed` (rad/s; for translate the oscillation speed), `amount?` (translate amplitude). All run together from the "Run motion" button. |
| `specs[]` | `{ "label": L, "value": L }` rows of the spec panel. |

Hotspots dim to 30 % when the model hides them and close their panel after half a second of being hidden. The ghost toggle fades `ghost` parts to 20 % opacity (depth write off); ghosted parts no longer hide hotspots.

UI strings (buttons, panel headings) live in `src/i18n.ts`.

## Add a product

1. Optimise the raw model: `node scripts/optimize-model.mjs raw.glb my-product` (writes `public/products/my-product/model.glb`, prints sizes and the node names).
2. Copy `public/products/placeholder/product.json` to `public/products/my-product/product.json`, set `model.src` to `model.glb`, and fill in parts, hotspots, animations and specs using the node names printed above.
3. `?product=my-product` to view it, or set `default` in `public/products/index.json`.

Model prep rules: name every explodable part as its own node, put pivots on the explode/rotation axis, keep the housing as separate nodes so it can be ghosted.

## Optimise script

`scripts/optimize-model.mjs <raw.glb> <product-id> [options]` uses gltf-transform: dedup, weld, prune, optional simplify, texture resize and WebP, then Meshopt (or Draco) compression. It keeps the node hierarchy. Options: `--simplify 0.5` (keep a fraction of triangles), `--compress meshopt|draco|none`, `--texture-size 2048`, `--texture-format webp|ktx2|none` (ktx2 needs `toktx` from KTX-Software), `--out file`.

## Performance notes

- Renderer pixel ratio is capped at 2 (1.5 on touch devices).
- The page paints an instant poster with a real progress bar (product.json, then GLB download progress).
- GLTFLoader, Meshopt, Draco and KTX2 are dynamic imports and the decoders are copied to `public/vendor/` at build; none of it is downloaded for the procedural model or until a GLB needs it.
- `npm run build` lists the initial-load and lazy files with raw and gzip sizes.

## Credits

- three.js (MIT), gltf-transform (MIT), Vite (MIT).
- Inter typeface, SIL Open Font License 1.1, bundled in `src/fonts/` (latin and latin-ext subsets, which include the Turkish letters).
- The placeholder gearbox is generated in code and released under the project licence.

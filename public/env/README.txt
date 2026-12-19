studio.hdr: "Studio Small 03" by Poly Haven (https://polyhaven.com/a/studio_small_03), CC0, downsampled to 128x64 with scripts/make-env.mjs (the light is blurred by the prefilter anyway).

Hangar environment (src/app/hangar.ts): no file here. The hangar is fully procedural (canvas-painted floor and wall textures, merged primitives), built in the browser when Hangar is first chosen, so it needs no texture or HDRI. The scale figure is the Factory's worker (factory-worker.glb, CC BY 4.0, credited under "Factory environment" below). The aircraft nose in the door opening is a hand-drawn silhouette (original).

Hangar background (src/app/hangar.ts, src/app/hangar-parts/):
hangar-props.glb (171 kB, lazy: fetched only when Hangar is first chosen) holds nine Poly Haven models, all CC0 (https://polyhaven.com/license: "Our assets are all licensed as CC0"), decimated and reduced to vertex colours with assets-src/hangar/make-props.py (Blender) and compressed with scripts/optimize-model.mjs:
  - Caged Hanging Light, Ulan Cabanilla      https://polyhaven.com/a/caged_hanging_light
  - Mounted Fluorescent Lights, Ulan Cabanilla https://polyhaven.com/a/mounted_fluorescent_lights
  - Tool Cart, Savva Zakharov                https://polyhaven.com/a/tool_cart
  - Industrial Storage Cart, Jule Bielitz    https://polyhaven.com/a/industrial_storage_cart
  - Ladder Sectioned 01, MP                  https://polyhaven.com/a/ladder_sectioned_01
  - Barrel_01, Barrel_02, Jorge Camacho      https://polyhaven.com/a/Barrel_01  https://polyhaven.com/a/Barrel_02
  - Barrel 03, Serhii Khromov                https://polyhaven.com/a/barrel_03
  - Korean Fire Extinguisher 01, UM Joorin   https://polyhaven.com/a/korean_fire_extinguisher_01
The dusk sky card, apron, parked airliner tail, corrugated wall normal map, signs, gantry crane, tarped engine and light cones are procedural (original work, no download).
Airport ground equipment (src/app/hangar-parts/ground.ts, ground-kit.ts, ground-vehicles.ts, ground-tools.ts): all procedural and original, no download and no texture but one soft contact-shadow blob. Low-poly, flat-shaded, static (no animation), merged into four draw calls with vertex colours. Beyond the door: three parked airliners (narrow-body and wide-body, no livery), a passenger stairs truck, a fuel bowser, a pushback tug and a belt loader. Inside, in four clusters well away from the engine: a stairs unit, ground power unit, docking stand, baggage tractor with two dollies, engine transport stand, tow bar, wheel chocks and cones, roller tool cabinets, hand tool boxes (one open) and two workbenches with a pegboard tool wall (spanners, sockets, ratchets, hammers, screwdrivers, pliers, hacksaw, coiled air hose). Phones leave out the smallest items. About 19k triangles in all.
No HDRI is used for the hangar (aircraft_workshop_01 was considered for reflections and left out: the studio environment already drives the metal, and a second environment would cost ~1 MB for a change the dim room hides).

Factory environment (src/app/factory.ts, src/app/factory-parts/, the pump set's Studio / Factory switch):
Fully procedural (canvas-painted epoxy floor, block-and-cladding wall with a window band, concrete plinth, merged-primitive pipework: flanged suction and discharge lines with a gate valve, a pressure gauge, a pipe support and a flexible conduit; a vertical tank silhouette; factory-parts/dressing.ts adds a standby pump set, a wall header with valves, strainer and gauges, a motor control centre with cable tray, a workbench with tool cabinet and a wall board of hanging tools, a railed sump with trench, extinguisher, hose reel, drums and a chain hoist, all original, static, dark vertex-coloured primitives). No texture or HDRI is downloaded. The lazy chunk also fetches a file the hangar already ships:
  - hangar-props.glb: four of its nine Poly Haven models are placed in the far background, all CC0 (https://polyhaven.com/license), credited above under "Hangar background": Industrial Storage Cart (Jule Bielitz), Korean Fire Extinguisher 01 (UM Joorin), Barrel_01 (Jorge Camacho), Barrel 03 (Serhii Khromov).
Nothing is non-commercial.
  The scale figure of the Factory and the Hangar (a worker in a hard hat, 1.8 m, factory-worker.glb, ~117 kB, 26,766 triangles):
    "Construction Worker" by katelaruine (Sketchfab), CC BY 4.0, modified.
    https://sketchfab.com/3d-models/construction-worker-9075b0deb11b40bca7f5ce8a8e7b63cb
    http://creativecommons.org/licenses/by/4.0/
    Changes: one animation frame skinned into a static standing pose, the rig and animations dropped, the parts joined into one
    mesh with plain per-part vertex colours (work jacket, trousers, boots, skin, yellow hard hat), scaled to 1.8 m, quantised and
    meshopt-compressed (scripts/bake-worker.mjs; the source file is kept in assets-src/worker/).

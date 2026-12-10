// Single source of truth for the turbofan model pipeline: which source meshes are kept, which part
// group each one goes to, what it is called and which material it gets.
//
// Source names are the glTF node names in the raw download (scene.gltf), "<node>_<material>_0".
// `smooth: <crease degrees>` rebuilds smooth normals (flat-shaded source skins) so they survive simplification.
// A rule matches a source node by exact name; `tris` tells apart two meshes that share a name.
// `drop: true` removes a mesh on purpose (decals/labels).
// `lathe: <crease degrees>` rebuilds the normals as those of a surface of revolution (coarse lofted casings).
// `splits` cut triangles out by centroid x (default) or radius (`by: 'r'`) into a mesh of their own.

/**
 * Neutral PBR materials, no textures. Colours are sRGB hex, converted to linear on write.
 * Blade materials are double sided: the blades are thin sheets, which vanish from behind with back-face culling (the fan looked sparse with the casing off).
 */
export const MATERIALS = {
  panel_grey:     { color: '#a9afb7', metallic: 0.2, roughness: 0.5, doubleSided: true },
  nacelle_alu:    { color: '#9ea3aa', metallic: 1.0, roughness: 0.4, doubleSided: true }, // brushed aluminium, a step darker than the titanium fan blades
  liner_dark:     { color: '#3b3e44', metallic: 0.6, roughness: 0.62, doubleSided: true },
  spinner_dark:   { color: '#2a2c31', metallic: 0.7, roughness: 0.3 },
  titanium:       { color: '#b9bdc3', metallic: 1.0, roughness: 0.3, doubleSided: true },
  steel_brushed:  { color: '#8f949b', metallic: 1.0, roughness: 0.46, doubleSided: true },
  dark_metal:     { color: '#4b4f56', metallic: 0.9, roughness: 0.52, doubleSided: true },
  compressor_alloy: { color: '#a5a9af', metallic: 1.0, roughness: 0.34, doubleSided: true },
  nickel_warm:    { color: '#b7a999', metallic: 1.0, roughness: 0.4, doubleSided: true },
  turbine_bronze: { color: '#7a6a5c', metallic: 1.0, roughness: 0.36, doubleSided: true },
  turbine_blue:   { color: '#56677a', metallic: 1.0, roughness: 0.36, doubleSided: true },
  shaft_steel:    { color: '#a3a8ae', metallic: 1.0, roughness: 0.28, doubleSided: true }, // open sleeves and collars show their inside
  exhaust_matte:  { color: '#303237', metallic: 0.8, roughness: 0.68, doubleSided: true },
  pipe_steel:     { color: '#9a9ea4', metallic: 1.0, roughness: 0.4, doubleSided: true }, // open pipe ends, a few flipped fitting triangles
  turbine_drum:   { color: '#56677a', metallic: 0.7, roughness: 0.6, doubleSided: true }, // the LP turbine drum is a mass of sub-pixel blades: a rougher, less metallic finish calms the specular sparkle
};

/** Part groups: root-level nodes, pivot on the engine axis. Order = order in the scene. */
export const GROUPS = [
  'nacelle_inlet', 'nacelle_aft', 'spinner', 'fan', 'ogv',
  'compressor_case', 'core_case_front', 'compressor_ip', 'compressor_hp',
  'combustor_case', 'combustor', 'turbine_case', 'turbine_hp', 'turbine_lp', 'shafts', 'bearings', 'exhaust_cone', 'accessories',
];

const R = (src, group, name, material, extra = {}) => ({ src, group, name, material, ...extra });

export const RULES = [
  // nacelle: inlet cowl (forward) and fan cowl (aft sleeve, no thrust reverser geometry); the pylon (strut, forward and aft fairings, aft heat shield over the exhaust) is dropped below
  R('Engine outer_Material.004_0', 'nacelle_inlet', 'inlet_lip', 'nacelle_alu'),
  R('Engine outer_Material.003_0', 'nacelle_inlet', 'inlet_skin', 'nacelle_alu'),
  // the patch on top (where the pylon root sat) is OUTER skin that the source filed under the inner barrel: cut it out (centroid r > 2.3) and give it the skin material
  R('Engine outer_Material.005_0', 'nacelle_inlet', 'inlet_inner_barrel', 'panel_grey',
    { splits: [{ by: 'r', range: [2.3, Infinity], group: 'nacelle_inlet', name: 'inlet_top_panel', material: 'nacelle_alu' }] }),
  // this "decal" is the only geometry that closes a 3.8 cm slot in inlet_skin (x -3.35..-3.31, lower 126 degrees): keep it, in the skin material, unsimplified
  R('Engine outer_Material.044_0', 'nacelle_inlet', 'inlet_stripe', 'nacelle_alu', { lathe: 50 }),
  R('Engine outer_No human logo for engine_0', null, 'label_decal', null, { drop: true }),
  R('Engine outer.003_Material.003_0', 'nacelle_aft', 'fan_cowl', 'nacelle_alu'), // its ring meets the inlet skin within 0.3 mm: no tuck needed once inlet_stripe closes the slot
  R('Engine outer.001_Material.017_0', 'nacelle_aft', 'cowl_band_left', 'nacelle_alu'),
  R('Engine outer.001_Material.018_0', 'nacelle_aft', 'cowl_band_right', 'nacelle_alu'),
  // pylon removed on purpose (strut + fairings + aft heat shield running over the exhaust); the engine mount lugs (group `mounts`) are dropped too
  R('Cube.001_Material.041_0', null, 'pylon_fairing', null, { drop: true }),
  R('Cube.001_Material.043_0', null, 'pylon_forward_fairing', null, { drop: true }),
  R('Cube.001_Material.042_0', null, 'pylon_aft_fairing', null, { drop: true }),

  // LP spool, front: spinner + fan
  R('Cone thingy on front_Material.001_0', 'spinner', 'spinner_cone', 'spinner_dark'),
  R('Cone thingy on front_Material.002_0', 'spinner', 'spinner_backplate', 'spinner_dark'),
  R('Cylinder.011_Material.039_0', 'fan', 'fan_blades', 'titanium'),
  R('Sphere.008__0', 'fan', 'fan_hub_balls', 'steel_brushed'),

  // static casings
  // Outlet guide vanes (stators behind the fan); there is no separate fan case mesh in the source.
  R('Cylinder.019_Material.038_0', 'ogv', 'outlet_guide_vanes', 'steel_brushed'),
  // One core cowl mesh does three jobs: compressor casing tube (x < 0.35), combustion chamber shell
  // (0.35 <= x < 1.20) and turbine casing (x >= 1.20). It is cut by triangle centroid x into three groups.
  R('Exahuster.001_Material.014_0', 'core_case_front', 'compressor_casing_tube', 'steel_brushed',
    { lathe: 50, splits: [
      { range: [0.35, 1.2], group: 'combustor_case', name: 'combustor_outer_casing', material: 'nickel_warm', lathe: 50 },
      { range: [1.2, Infinity], group: 'turbine_case', name: 'turbine_casing', material: 'steel_brushed', lathe: 50 },
    ] }),

  // low-pressure compressor / booster (forward, turns with the fan), high-pressure compressor (aft); static casing meshes go to compressor_case
  R('Blaes in inside 1_Material.008_0', 'compressor_ip', 'ip_blades', 'compressor_alloy', { tris: 73628 }),
  R('Blaes in inside 1_Material.008_0', 'compressor_ip', 'lp_blades_rear', 'compressor_alloy', { tris: 17380 }),
  R('Blaes in inside 1_Material.006_0', 'compressor_ip', 'ip_drum', 'dark_metal'),
  R('Cylinder.001_Material.030_0', 'compressor_case', 'flange_bolt_rings', 'steel_brushed'),
  R('Cylinder.010_Material.032_0', 'compressor_case', 'casing_rings', 'steel_brushed'),
  R('Cube.014_Material.031_0', 'compressor_case', 'bleed_port_panels', 'dark_metal'),
  R('parts 1_Material.024_0', 'compressor_ip', 'ip_front_cap', 'steel_brushed'),
  R('Blaes in inside 2.016_Material.008_0', 'compressor_hp', 'hp_blades', 'compressor_alloy', { tris: 48228 }),
  R('Blaes in inside 2.016_Material.008_0', 'compressor_hp', 'hp_blades_rear', 'compressor_alloy', { tris: 20028 }),

  // combustor: fuel manifold rings around the chamber casing; turbine casing tabs are not combustor hardware
  R('Cube.011_Material.033_0', 'combustor', 'fuel_manifold_rings', 'nickel_warm'),
  R('Cube.017_Material.013_0', null, 'rear_mount_lugs', null, { drop: true }), // engine mount lugs removed on purpose, together with the pylon
  R('Cube.015_Material.034_0', 'turbine_case', 'casing_tabs', 'nickel_warm'),

  // turbines: HP disc, LP drum
  R('Blaes in inside 2.001_Material.008_0', 'turbine_hp', 'hp_turbine_blades', 'turbine_bronze'),
  R('parts 3.002__0', 'turbine_hp', 'hp_turbine_hub', 'turbine_bronze'),
  R('Cube.004_Material.019_0', 'turbine_lp', 'lp_turbine_drum', 'turbine_drum'),
  R('parts 3.003_Material.029_0', 'turbine_lp', 'lp_spacer_rings', 'turbine_blue'),

  // shafts: LP spool shaft, bearing parts (the two HP shaft sleeves belong to compressor_hp)
  // the aft drum of the LP shaft (x > 1.9) is the LP turbine's own drum: it leaves with turbine_lp instead of staying behind as a bulb in the exploded view
  R('Main tube_Material.020_0', 'shafts', 'lp_shaft', 'shaft_steel',
    { splits: [{ range: [1.9, Infinity], group: 'turbine_lp', name: 'lp_shaft_aft_drum', material: 'shaft_steel' }] }),
  R('parts 3_Material.022_0', 'shafts', 'ip_shaft_outer', 'shaft_steel'),
  R('parts 2_Material.028_0', 'shafts', 'ip_shaft_inner', 'shaft_steel'),
  R('parts 3.001_Material.021_0', 'compressor_hp', 'hp_shaft_outer', 'shaft_steel'),
  R('parts 2.001_Material.027_0', 'compressor_hp', 'hp_shaft_inner', 'shaft_steel'),
  // the front bearing parts are static structure: their own unlisted group, so the LP spin of `shafts` does not carry them around the axis
  R('Cube.010_Material.025_0', 'bearings', 'front_bearing_housing', 'steel_brushed'),
  R('parts 3.004_Material.026_0', 'bearings', 'front_bearing_sleeve', 'shaft_steel'),
  R('Cube__0', 'bearings', 'front_bearing_key', 'steel_brushed'),
  R('Cylinder_Material.023_0', 'shafts', 'mid_shaft_collar', 'shaft_steel'),

  // exhaust
  R('Exahuster.001_Material.040_0', 'exhaust_cone', 'exhaust_plug', 'exhaust_matte', { smooth: 60 }),

  // accessories: oil/fuel pipes and fittings
  R('NurbsPath.001_Material.010_0', 'accessories', 'pipe_upper', 'pipe_steel'),
  R('NurbsPath.002_Material.012_0', 'accessories', 'pipe_right', 'pipe_steel'),
  R('NurbsPath.003_Material.009_0', 'accessories', 'pipe_left', 'pipe_steel'),
  R('NurbsPath.004_Material.012_0', 'accessories', 'pipe_manifold', 'pipe_steel'),
  R('Cylinder.007_Material.007_0', 'accessories', 'fitting_ring', 'pipe_steel'),
  R('Cylinder.012_Material.036_0', 'accessories', 'fitting_a', 'pipe_steel'),
  R('Cylinder.015_Material.037_0', 'accessories', 'fitting_b', 'pipe_steel'),
  R('Cylinder.017__0', 'accessories', 'fitting_c', 'pipe_steel'),
  R('Cube.013_Material.035_0', 'accessories', 'pipe_bracket', 'pipe_steel'),
  R('Cube.016_Material.013_0', 'accessories', 'pipe_clip', 'pipe_steel'),
];

/** Anything the rules above do not name ends up here and is reported by the build. */
export const FALLBACK = { group: 'accessories', material: 'pipe_steel' };

/**
 * Parts the source does not have. `lathe`: a tube around the axis from (x[0], r[0]) to (x[1], r[1]).
 * fan_case_liner: the source has no bypass-duct outer wall between the inlet barrel (ends x -2.9, r 1.87-2.11) and the
 * fan cowl (starts x -1.1, r 1.96-2.02), so the nacelle read as two separate tubes. Plain wall, no detail.
 */
export const PROCEDURAL = [
  { kind: 'lathe', group: 'nacelle_inlet', name: 'fan_case_liner', material: 'panel_grey', x: [-2.9, -1.0], r: [1.98, 2.02], segments: 64 },
];

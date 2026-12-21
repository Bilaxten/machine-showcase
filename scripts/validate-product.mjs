// Build-time check of every public/products/*/product.json: schema version, references between parts, hotspots,
// tour, airflow, story and regimes, both languages on every text, a source on every spec. Exits 1 on any error
// (runs in `prebuild`, so a broken product file fails the build instead of showing up in the browser).
//   node scripts/validate-product.mjs [product-id ...]
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const SCHEMA_VERSION = 1; // keep in step with src/types.ts
const VIEW_MODES = ['normal', 'xray', 'casingoff'];
const root = fileURLToPath(new URL('../public/products/', import.meta.url));

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isUrl = (v) => typeof v === 'string' && /^https?:\/\/[^\s/]+\.[^\s/]+/.test(v);

/** The JSON chunk of a GLB (node, material and extension names), without decoding any geometry. */
function glbJson(file) {
  const buf = readFileSync(file);
  if (buf.length < 20 || buf.readUInt32LE(0) !== 0x46546c67) return null;
  return JSON.parse(buf.toString('utf8', 20, 20 + buf.readUInt32LE(12)));
}

/** Validates one parsed product; returns a list of error strings (path: message). */
export function validateProduct(p, { dir } = {}) {
  const errors = [];
  const err = (path, msg) => errors.push(`${path}: ${msg}`);

  /** An L value: a non-empty string, or an object with non-empty `en` and `tr`. */
  const text = (path, v, { both = true } = {}) => {
    if (typeof v === 'string') { if (!v.trim()) err(path, 'empty text'); else if (both) err(path, 'plain string: needs { en, tr } (both languages)'); return; }
    if (!isObj(v)) { err(path, 'missing text'); return; }
    for (const l of ['en', 'tr']) if (typeof v[l] !== 'string' || !v[l].trim()) err(path, `missing "${l}"`);
  };
  /**
   * A displayed value: a number, a non-empty string, a { en, tr } text, or a quantity { n, dp?, unit?, alt? } / { ratio: [a, b], dp? }
   * that is formatted per language (so Turkish gets 4,483 m and not 4.483 m).
   */
  const quantity = (path, v, { depth = 0 } = {}) => {
    if (!isObj(v)) { err(path, 'needs a number'); return; }
    if (Array.isArray(v.ratio)) { if (v.ratio.length !== 2 || !v.ratio.every((n) => typeof n === 'number' && Number.isFinite(n))) err(`${path}.ratio`, 'needs [a, b] numbers'); }
    else if (typeof v.n !== 'number' || !Number.isFinite(v.n)) err(`${path}.n`, 'needs a number (or ratio: [a, b])');
    if (v.dp !== undefined && !(Number.isInteger(v.dp) && v.dp >= 0 && v.dp <= 6)) err(`${path}.dp`, 'must be an integer 0-6');
    if (v.unit !== undefined) text(`${path}.unit`, v.unit, { both: false });
    if (v.alt !== undefined) { if (depth > 0) err(`${path}.alt`, 'only one alternate unit'); else quantity(`${path}.alt`, v.alt, { depth: 1 }); }
  };
  const value = (path, v) => {
    if (typeof v === 'number') { if (!Number.isFinite(v)) err(path, 'not a finite number'); return; }
    if (typeof v === 'string') { if (!v.trim()) err(path, 'empty value'); return; }
    if (isObj(v) && ('n' in v || 'ratio' in v)) { quantity(path, v); return; }
    text(path, v);
  };
  /** Collect ids of a list and report duplicates / missing ids. */
  const ids = (path, list) => {
    const seen = new Set();
    (list ?? []).forEach((x, i) => {
      if (!x || typeof x.id !== 'string' || !x.id) { err(`${path}[${i}]`, 'missing id'); return; }
      if (seen.has(x.id)) err(`${path}[${i}]`, `duplicate id "${x.id}"`);
      seen.add(x.id);
    });
    return seen;
  };

  if (p.schemaVersion !== SCHEMA_VERSION) err('schemaVersion', `must be ${SCHEMA_VERSION}, found ${JSON.stringify(p.schemaVersion)}`);
  text('title', p.title);
  text('tagline', p.tagline);
  if (!p.model || (!p.model.src && !p.model.procedural)) err('model', 'needs src or procedural');
  if (p.model?.round !== undefined) {
    const glb = dir && p.model.src && existsSync(join(dir, p.model.src)) ? glbJson(join(dir, p.model.src)) : null;
    const nodeNames = new Set((glb?.nodes ?? []).map((n) => n.name));
    if (!Array.isArray(p.model.round) || !p.model.round.every((s) => typeof s === 'string' && s.trim())) err('model.round', 'must be an array of non-empty node names');
    else p.model.round.forEach((s, i) => { if (glb && !nodeNames.has(s)) err(`model.round[${i}]`, `node "${s}" not in the GLB`); });
  }

  const parts = ids('parts', p.parts);
  const hotspots = ids('hotspots', p.hotspots);
  const needPart = (path, id) => { if (!parts.has(id)) err(path, `unknown part "${id}"`); };
  const needHotspot = (path, id) => { if (!hotspots.has(id)) err(path, `unknown hotspot "${id}"`); };

  (p.parts ?? []).forEach((x, i) => text(`parts[${i}].name`, x.name));
  (p.parts ?? []).forEach((x, i) => { if (x.hideWhenExploded !== undefined && !(Array.isArray(x.hideWhenExploded) && x.hideWhenExploded.every((n) => typeof n === 'string' && n))) err(`parts[${i}].hideWhenExploded`, 'needs a list of mesh names'); });
  const categoryNumbers = new Set((p.categories ?? []).map((c) => c.n));
  (p.parts ?? []).forEach((x, i) => { if (x.category !== undefined && !categoryNumbers.has(x.category)) err(`parts[${i}].category`, `unknown category ${x.category}`); });
  (p.categories ?? []).forEach((c, i) => {
    text(`categories[${i}].name`, c.name);
    if (c.hotspot !== undefined) needHotspot(`categories[${i}].hotspot`, c.hotspot);
  });
  (p.hotspots ?? []).forEach((h, i) => {
    text(`hotspots[${i}].title`, h.title);
    text(`hotspots[${i}].body`, h.body);
    if (h.part !== undefined) needPart(`hotspots[${i}].part`, h.part);
    else if (!h.worldAnchor) err(`hotspots[${i}]`, 'needs part or worldAnchor');
    (h.children ?? []).forEach((c, j) => needPart(`hotspots[${i}].children[${j}]`, c));
    if (h.viewMode !== undefined && !VIEW_MODES.includes(h.viewMode)) err(`hotspots[${i}].viewMode`, `unknown view mode "${h.viewMode}"`);
  });

  (p.tour ?? []).forEach((s, i) => {
    needHotspot(`tour[${i}].hotspot`, s.hotspot);
    (s.highlight ?? []).forEach((id, j) => needPart(`tour[${i}].highlight[${j}]`, id));
    if (s.viewMode !== undefined && !VIEW_MODES.includes(s.viewMode)) err(`tour[${i}].viewMode`, `unknown view mode "${s.viewMode}"`);
  });

  if (p.airflow) {
    const colors = new Set(Object.keys(p.airflow.colors ?? {}));
    const needColor = (path, c) => { if (!colors.has(c)) err(path, `unknown colour "${c}"`); };
    (p.airflow.streams ?? []).forEach((s, i) => {
      (s.ramp ?? []).forEach((r, j) => needColor(`airflow.streams[${i}].ramp[${j}]`, r[1]));
      (s.follow ?? []).forEach((f, j) => needPart(`airflow.streams[${i}].follow[${j}]`, f[1]));
    });
    (p.airflow.steps ?? []).forEach((s, i) => needHotspot(`airflow.steps[${i}].hotspot`, s.hotspot));
    (p.airflow.legend ?? []).forEach((l, i) => { needColor(`airflow.legend[${i}].color`, l.color); text(`airflow.legend[${i}].label`, l.label); });
    if (p.airflow.plume?.follow) needPart('airflow.plume.follow', p.airflow.plume.follow);
  }

  // flow toggle: what the Airflow / Water flow button shows
  if (p.flow) {
    if (!['air', 'water'].includes(p.flow.kind)) err('flow.kind', `unknown kind "${p.flow.kind}" (air or water)`);
    if (p.flow.kind === 'air' && !p.airflow) err('flow', 'an air flow needs the `airflow` data');
    if (p.flow.label) text('flow.label', p.flow.label);
    const fc = new Set(Object.keys(p.flow.kind === 'water' ? p.flow.colors ?? {} : p.airflow?.colors ?? {}));
    (p.flow.legend ?? []).forEach((l, i) => { if (!fc.has(l.color)) err(`flow.legend[${i}].color`, `unknown colour "${l.color}"`); text(`flow.legend[${i}].label`, l.label); });
    if (p.flow.kind === 'water') {
      for (const id of ['suction_flange', 'discharge_flange']) needPart(`flow (water flow measures the model from part "${id}")`, id);
      const sb = p.flow.speedBy;
      const opt = sb && p.configurator?.options?.find((o) => o.id === sb.option);
      if (sb && !opt) err('flow.speedBy.option', `unknown configurator option "${sb.option}"`);
      for (const [k, v] of Object.entries(sb?.factors ?? {})) {
        if (opt && !opt.choices.some((c) => c.id === k)) err(`flow.speedBy.factors.${k}`, 'not a choice of that option');
        if (typeof v !== 'number' || !(v >= 0)) err(`flow.speedBy.factors.${k}`, 'needs a number >= 0');
      }
    }
  }

  // regimes
  const regimes = ids('regimes', p.regimes);
  (p.regimes ?? []).forEach((r, i) => {
    text(`regimes[${i}].label`, r.label);
    for (const k of ['fanRpm', 'airflowSpeed', 'hotGlow']) if (typeof r[k] !== 'number' || !Number.isFinite(r[k]) || r[k] < 0) err(`regimes[${i}].${k}`, 'needs a number >= 0');
    if (typeof r.hotGlow === 'number' && r.hotGlow > 1) err(`regimes[${i}].hotGlow`, 'must be 0-1');
  });

  // story
  if (p.story !== undefined) {
    if (!Array.isArray(p.story.steps) || !p.story.steps.length) err('story.steps', 'needs at least one step');
    const stepIds = ids('story.steps', p.story.steps);
    void stepIds;
    (p.story.steps ?? []).forEach((s, i) => {
      const at = `story.steps[${i}]`;
      text(`${at}.caption`, s.caption);
      if (typeof s.duration !== 'number' || !(s.duration > 0)) err(`${at}.duration`, 'needs a number > 0 (seconds)');
      if (s.hotspot !== undefined) needHotspot(`${at}.hotspot`, s.hotspot);
      (s.highlight ?? []).forEach((id, j) => needPart(`${at}.highlight[${j}]`, id));
      if (s.regime !== undefined && !regimes.has(s.regime)) err(`${at}.regime`, `unknown regime "${s.regime}"`);
      if (s.state?.viewMode !== undefined && !VIEW_MODES.includes(s.state.viewMode)) err(`${at}.state.viewMode`, `unknown view mode "${s.state.viewMode}"`);
      if (s.state?.explode !== undefined && !(s.state.explode >= 0 && s.state.explode <= 100)) err(`${at}.state.explode`, 'must be 0-100');
      if (s.state?.section !== undefined && !(s.state.section >= 0 && s.state.section <= 1)) err(`${at}.state.section`, 'must be 0-1');
      for (const key of ['view', 'phoneView']) {
        const v = s[key];
        if (v !== undefined && !(Array.isArray(v.position) && v.position.length === 3 && Array.isArray(v.target) && v.target.length === 3)) err(`${at}.${key}`, 'needs position and target as [x, y, z]');
      }
      const v = s.view;
      if (!s.hotspot && !v) err(at, 'needs a hotspot or its own view (no camera pose otherwise)');
    });
  }

  // About: performance rows are text, a quantity, or a figure from the build (stat) or the running page (live)
  (p.about?.performance ?? []).forEach((r, i) => {
    const at = `about.performance[${i}]`;
    text(`${at}.label`, r.label);
    const sources = ['value', 'stat', 'live'].filter((k) => r[k] !== undefined);
    if (sources.length !== 1) err(at, `needs exactly one of value, stat, live (found ${sources.join(', ') || 'none'})`);
    if (r.value !== undefined) value(`${at}.value`, r.value);
    if (r.stat !== undefined && !['model', 'jsGzip', 'firstVisit'].includes(r.stat)) err(`${at}.stat`, `unknown stat "${r.stat}"`);
    if (r.live !== undefined && !['triangles', 'firstRender', 'heap', 'geometry'].includes(r.live)) err(`${at}.live`, `unknown live figure "${r.live}"`);
  });
  if (p.credit?.titleNote !== undefined) text('credit.titleNote', p.credit.titleNote);
  if (p.credit?.environment !== undefined) {
    const e = p.credit.environment;
    for (const k of ['env', 'title', 'url', 'author']) if (typeof e[k] !== 'string' || !e[k]) err(`credit.environment.${k}`, 'needs a non-empty string');
    if (!e.license?.name || !e.license?.url) err('credit.environment.license', 'needs name and url');
    if (e.modified !== undefined) text('credit.environment.modified', e.modified);
  }

  // specs: every one with a source
  (p.specs ?? []).forEach((s, i) => {
    const at = `specs[${i}]`;
    text(`${at}.key`, s.key);
    value(`${at}.value`, s.value);
    if (s.note !== undefined) text(`${at}.note`, s.note);
    if (!isUrl(s.source)) err(`${at}.source`, 'needs a source URL (http/https)');
    if (s.group !== undefined && s.group !== 'model' && s.group !== 'real') err(`${at}.group`, 'must be model or real');
    if (s.sourceLabel !== undefined) text(`${at}.sourceLabel`, s.sourceLabel);
    if (s.unit !== undefined && typeof s.unit !== 'string') err(`${at}.unit`, 'must be a string');
    if (s.hotspot !== undefined) needHotspot(`${at}.hotspot`, s.hotspot);
  });

  // dimension lines: real figures, each with an official source and the quoted passage
  if (p.dimensions !== undefined) {
    text('dimensions.caption', p.dimensions.caption);
    if (!Array.isArray(p.dimensions.items) || !p.dimensions.items.length) err('dimensions.items', 'needs at least one dimension');
    ids('dimensions.items', p.dimensions.items);
    const OFFICIAL = /^https:\/\/([a-z0-9-]+\.)*(rolls-royce\.com|easa\.europa\.eu)\//i;
    (p.dimensions.items ?? []).forEach((d, i) => {
      const at = `dimensions.items[${i}]`;
      text(`${at}.label`, d.label);
      for (const k of ['a', 'b', 'offset']) if (!(Array.isArray(d[k]) && d[k].length === 3 && d[k].every((n) => typeof n === 'number' && Number.isFinite(n)))) err(`${at}.${k}`, 'needs [x, y, z] numbers');
      if (Array.isArray(d.a) && Array.isArray(d.b) && d.a.join() === d.b.join()) err(at, 'a and b must differ');
      if (typeof d.value === 'string' ? !/\d/.test(d.value) : !isObj(d.value) || !('n' in d.value || 'ratio' in d.value)) err(`${at}.value`, 'needs the real figure with its unit (a quantity { n, dp, unit } is formatted per language)');
      else if (typeof d.value !== 'string') quantity(`${at}.value`, d.value);
      if (!isUrl(d.source)) err(`${at}.source`, 'needs a source URL (http/https)');
      else if (d.basis !== undefined && d.basis !== 'real' && d.basis !== 'model') err(`${at}.basis`, 'must be real or model');
      else if (d.basis !== 'model' && !OFFICIAL.test(d.source)) err(`${at}.source`, 'real-machine figures must come from an official document (rolls-royce.com or easa.europa.eu)');
      text(`${at}.sourceLabel`, d.sourceLabel);
      if ([d.quote?.en ?? d.quote, d.quote?.tr ?? d.quote].some((q) => typeof q !== 'string' || q.length < 8)) err(`${at}.quote`, 'needs the quoted passage of the source');
    });
  }

  // configurator: options with choices that swap nodes or paint a material; every node must exist in the GLB
  if (p.configurator !== undefined) {
    const glb = dir && p.model?.src && existsSync(join(dir, p.model.src)) ? glbJson(join(dir, p.model.src)) : null;
    const nodeNames = new Set((glb?.nodes ?? []).map((n) => n.name));
    const materialNames = new Set((glb?.materials ?? []).map((m) => m.name));
    const variantNames = new Set((glb?.extensions?.KHR_materials_variants?.variants ?? []).map((x) => x.name));
    if (p.configurator.note !== undefined) text('configurator.note', p.configurator.note);
    if (!Array.isArray(p.configurator.options) || !p.configurator.options.length) err('configurator.options', 'needs at least one option');
    ids('configurator.options', p.configurator.options);
    const optionCodes = new Set();
    (p.configurator.options ?? []).forEach((o, i) => {
      const at = `configurator.options[${i}]`;
      text(`${at}.label`, o.label);
      if (!/^[a-z]$/.test(o.code ?? '')) err(`${at}.code`, 'needs one lowercase letter');
      else if (optionCodes.has(o.code)) err(`${at}.code`, `duplicate code "${o.code}"`); else optionCodes.add(o.code);
      const choiceIds = ids(`${at}.choices`, o.choices);
      if (!choiceIds.has(o.default)) err(`${at}.default`, `unknown choice "${o.default}"`);
      if (o.target !== undefined && glb && !materialNames.has(o.target)) err(`${at}.target`, `material "${o.target}" not in the GLB`);
      const choiceCodes = new Set();
      (o.choices ?? []).forEach((c, j) => {
        const cat = `${at}.choices[${j}]`;
        text(`${cat}.label`, c.label);
        if (c.detail !== undefined) text(`${cat}.detail`, c.detail);
        if (!/^[a-z0-9]$/.test(c.code ?? '')) err(`${cat}.code`, 'needs one character a-z or 0-9');
        else if (choiceCodes.has(c.code)) err(`${cat}.code`, `duplicate code "${c.code}"`); else choiceCodes.add(c.code);
        for (const [partId, node] of Object.entries(c.nodes ?? {})) {
          needPart(`${cat}.nodes.${partId}`, partId);
          if (glb && !nodeNames.has(node)) err(`${cat}.nodes.${partId}`, `node "${node}" not in the GLB`);
        }
        if (c.color !== undefined && !/^#[0-9a-f]{6}$/i.test(c.color)) err(`${cat}.color`, 'needs a #rrggbb colour');
        if (c.color !== undefined && !o.target) err(`${cat}`, 'a colour needs the option to name its target material');
        if (c.variant !== undefined && glb && !variantNames.has(c.variant)) err(`${cat}.variant`, `variant "${c.variant}" not in the GLB (KHR_materials_variants)`);
        for (const [did, ov] of Object.entries(c.dimensions ?? {})) {
          if (!(p.dimensions?.items ?? []).some((d) => d.id === did)) { err(`${cat}.dimensions.${did}`, 'no such dimension in `dimensions.items`'); continue; }
          for (const k of ['a', 'b', 'offset']) if (ov[k] !== undefined && !(Array.isArray(ov[k]) && ov[k].length === 3 && ov[k].every((n) => typeof n === 'number'))) err(`${cat}.dimensions.${did}.${k}`, 'needs [x, y, z] numbers');
          if (ov.value !== undefined) value(`${cat}.dimensions.${did}.value`, ov.value);
        }
      });
    });
    // each part's own node (the default choice) must be one of the nodes its choices offer
    for (const part of p.parts ?? []) {
      const offered = (p.configurator.options ?? []).flatMap((o) => (o.choices ?? []).map((c) => c.nodes?.[part.id])).filter(Boolean);
      if (offered.length && !offered.includes(part.node)) err(`parts.${part.id}.node`, `"${part.node}" is not one of the configurator's nodes for this part`);
    }
  }

  // AR (optional; without it the viewer shows no AR button): one USDZ (iOS) and one GLB (Android) per size, built by scripts/build-ar.mjs
  if (p.ar !== undefined) {
    text('ar.note', p.ar.note);
    if (!Array.isArray(p.ar.sizes) || !p.ar.sizes.length) err('ar.sizes', 'needs at least one size');
    ids('ar.sizes', p.ar.sizes);
    (p.ar.sizes ?? []).forEach((z, i) => {
      const at = `ar.sizes[${i}]`;
      text(`${at}.label`, z.label);
      if (typeof z.lengthM !== 'number' || !(z.lengthM > 0) || z.lengthM > 100) err(`${at}.lengthM`, 'needs the overall length in metres (a number > 0)');
      if (typeof z.triangles === 'number' ? !(z.triangles >= 1000) : z.triangles !== undefined) err(`${at}.triangles`, 'must be a number >= 1000');
      for (const [k, ext] of [['usdz', /\.usdz$/i], ['glb', /\.glb$/i]]) {
        if (typeof z[k] !== 'string' || !ext.test(z[k]) || /^([a-z]+:|\/|\.\.)/i.test(z[k])) { err(`${at}.${k}`, `needs a relative path to a ${k} file inside the product folder`); continue; }
        if (dir && !existsSync(join(dir, z[k]))) err(`${at}.${k}`, `file not found: ${z[k]} (run: node scripts/build-ar.mjs <product>)`);
      }
    });
    if (Array.isArray(p.ar.sizes) && p.ar.sizes[0] && p.credit?.license === undefined) err('credit.license', 'AR files carry the credit: needs credit.license');
  }

  // product-specific wording (src/types.ts ProductUi): every entry is a { en, tr } text
  if (p.ui !== undefined) {
    const KEYS = ['engineBtn', 'engineControls', 'play', 'pause', 'storyTitle', 'storyInvite', 'introLine', 'seeInsideTip', 'aboutWhat', 'spin'];
    for (const [k, v] of Object.entries(p.ui)) { if (!KEYS.includes(k)) err(`ui.${k}`, `unknown label (${KEYS.join(', ')})`); else text(`ui.${k}`, v); }
  }

  if (p.cta !== undefined) {
    text('cta.label', p.cta.label);
    if (typeof p.cta.href !== 'string' || !/^(https?:\/\/|mailto:|\/|#)/.test(p.cta.href)) err('cta.href', 'needs an http(s), mailto, absolute-path or # link');
  }

  const envs = ids('environments', p.environments);
  (p.environments ?? []).forEach((e, i) => {
    const at = `environments[${i}]`;
    text(`${at}.label`, e.label);
    if (!['studio', 'hangar', 'factory'].includes(e.id)) err(`${at}.id`, `unknown environment "${e.id}" (studio, hangar, factory)`);
    const vec3 = (path, v) => { if (!Array.isArray(v) || v.length !== 3 || !v.every((n) => typeof n === 'number' && Number.isFinite(n))) err(path, 'needs [x, y, z] numbers'); };
    for (const [name, pose] of Object.entries(e.poses ?? {})) { vec3(`${at}.poses.${name}.position`, pose?.position); vec3(`${at}.poses.${name}.target`, pose?.target); }
    if (e.id === 'hangar') {
      if (e.stand !== undefined) {
        const m = e.stand?.mounts;
        if (!Array.isArray(m) || m.length < 1 || m.length > 4) err(`${at}.stand.mounts`, 'needs 1-4 mounts { x, radius }');
        else m.forEach((q, j) => { if (!(typeof q?.x === 'number' && typeof q?.radius === 'number' && q.radius > 0)) err(`${at}.stand.mounts[${j}]`, 'needs numbers x and radius > 0'); });
      }
      if (e.metresPerUnit !== undefined && !(typeof e.metresPerUnit === 'number' && e.metresPerUnit > 0)) err(`${at}.metresPerUnit`, 'must be a number > 0');
    }
    if (e.id === 'factory') {
      const f = e.factory;
      const num3 = (path, v) => { if (!Array.isArray(v) || v.length !== 3 || !v.every((n) => typeof n === 'number' && Number.isFinite(n))) err(path, 'needs [x, y, z] numbers'); };
      if (typeof f !== 'object' || f === null) err(`${at}.factory`, 'a factory needs its `factory` data (ports, terminals, anchors)');
      else {
        for (const name of ['suction', 'discharge']) {
          const q = f.ports?.[name], pa = `${at}.factory.ports.${name}`;
          if (!q) { err(pa, 'missing port'); continue; }
          num3(`${pa}.at`, q.at); num3(`${pa}.dir`, q.dir);
          for (const k of ['flangeR', 'flangeT', 'pipeR', 'boltCircle', 'bolts']) if (!(typeof q[k] === 'number' && q[k] > 0)) err(`${pa}.${k}`, 'must be a number > 0');
        }
        for (const [id, v] of Object.entries(f.terminals ?? {})) num3(`${at}.factory.terminals.${id}`, v);
        if (!Object.keys(f.terminals ?? {}).length) err(`${at}.factory.terminals`, 'needs at least one terminal position');
        if (!Array.isArray(f.anchors?.x) || typeof f.anchors?.z !== 'number') err(`${at}.factory.anchors`, 'needs { x: [..], z }');
      }
    }
  });
  void envs;

  return errors;
}

/** products/index.json: the default product and the switcher's list (every entry needs a product folder, both-language names). */
function checkIndex() {
  let bad = 0;
  const file = join(root, 'index.json');
  let idx;
  try { idx = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { console.error(`validate-product: index.json is not valid JSON: ${e.message}`); return 1; }
  const fail = (m) => { console.error(`validate-product: index.json: ${m}`); bad++; };
  const list = idx.products ?? [];
  if (typeof idx.default !== 'string' || !existsSync(join(root, idx.default, 'product.json'))) fail(`default "${idx.default}" has no product folder`);
  if (idx.products !== undefined && !Array.isArray(idx.products)) fail('products must be a list');
  if (list.length && !list.some((x) => x.id === idx.default)) fail('the default product is not in the list');
  for (const x of list) {
    if (!existsSync(join(root, String(x.id), 'product.json'))) fail(`"${x.id}" has no product folder`);
    for (const k of ['title', 'short']) for (const l of ['en', 'tr']) if (typeof x[k]?.[l] !== 'string' || !x[k][l].trim()) fail(`"${x.id}": ${k}.${l} missing`);
  }
  if (!bad) console.log(`validate-product: index.json ok (${list.length} products)`);
  return bad;
}

function main() {
  const only = process.argv.slice(2);
  const dirs = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(root, d.name, 'product.json'))).map((d) => d.name).filter((n) => !only.length || only.includes(n));
  let bad = 0;
  for (const name of dirs) {
    let product;
    try { product = JSON.parse(readFileSync(join(root, name, 'product.json'), 'utf8')); } catch (e) { console.error(`validate-product: ${name}/product.json is not valid JSON: ${e.message}`); bad++; continue; }
    const errors = validateProduct(product, { dir: join(root, name) });
    if (errors.length) { bad += errors.length; console.error(`validate-product: ${name}/product.json`); for (const e of errors) console.error(`  ${e}`); }
    else console.log(`validate-product: ${name} ok`);
  }
  if (!only.length) bad += checkIndex();
  if (bad) { console.error(`validate-product: ${bad} error(s), build stopped`); process.exit(1); }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();

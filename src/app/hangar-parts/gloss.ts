import { Vector2, Vector3, type MeshStandardMaterial } from 'three';

/**
 * A polished floor that mirrors the room's lamps (and the engine hanging over it) without rendering the scene twice: the mirrored view ray is
 * met with the lamps' plane. Every lamp is a soft spot there, drawn out along the line of sight the way a coated floor does it (the flatter the
 * view, the longer the streak), in two layers: a narrow one from the clear coat and a wide one from the worn surface. The light in a spot is
 * kept, so a wider spot is a weaker one, and it fades with the distance. The lamps are a regular grid.
 * The scene's own directional lights (one of them casts no shadow) leave no highlight here: the floor shows lamps one can see, nothing else.
 */
export interface Gloss {
  /** World height of the lamps, their half size (x, z), first x, spacing, count, and the rows' z. */
  y: number; half: [number, number]; x0: number; dx: number; nx: number; rows: number[];
  colour: [number, number, number];
  /** Distance over which the reflections fade out. */
  fade: number;
  /** A mirrored nacelle: a body of revolution along x. Its middle (world), half length, largest radius, and its colour in the room's light. */
  body?: { at: Vector3; half: number; radius: number; shade: [number, number, number]; size?: Vector2 };
  /** The worker standing on the floor: where (world x, z), units per metre. Shown with the body. */
  man?: { at: Vector2; unit: number };
  /** The room's walls in the coat: a soft sheen that grows as the view flattens. */
  sheen: [number, number, number];
  /** 0-1: how much of the man, and of the body, shows. */
  manOn?: { value: number };
  bodyOn?: { value: number };
}

export function glossFloor(m: MeshStandardMaterial, g: Gloss): MeshStandardMaterial {
  const before = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (s, r) => {
    before.call(m, s, r);
    Object.assign(s.uniforms, {
      gGrid: { value: new Vector3(g.x0, g.dx, g.nx - 1) }, gHalf: { value: new Vector2(...g.half) }, gY: { value: g.y }, gCol: { value: new Vector3(...g.colour) }, gFade: { value: g.fade },
      gAt: { value: g.body?.at ?? new Vector3() }, gSize: { value: g.body?.size ?? new Vector2(g.body?.half ?? 1, g.body?.radius ?? 1) }, gShade: { value: new Vector3(...(g.body?.shade ?? [0, 0, 0])) }, gOn: g.bodyOn ?? { value: 0 }, gManOn: g.manOn ?? { value: 0 }, gSheen: { value: new Vector3(...g.sheen) }, gMan: { value: new Vector3(g.man?.at.x ?? 0, g.man?.at.y ?? 0, g.man?.unit ?? 1) },
    });
    s.vertexShader = 'varying vec3 vGw;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vGw = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = `varying vec3 vGw; uniform vec3 gGrid, gCol, gAt, gShade, gSheen, gMan; uniform vec2 gHalf, gSize; uniform float gY, gOn, gManOn, gFade;
      float gSpot(vec2 d, vec2 h, float ry, float w) {
        vec2 a = vec2(dot(d, h), d.x * h.y - d.y * h.x), e = 0.62 * vec2(gHalf.x * abs(h.x) + gHalf.y * abs(h.y), gHalf.x * abs(h.y) + gHalf.y * abs(h.x));
        vec2 v = e * e + w * w * vec2(5.0 / max(ry * ry, 0.02), 0.02 + ry * ry * 1.6);
        return e.x * e.y / sqrt(v.x * v.y) * exp(-0.5 * (a.x * a.x / v.x + a.y * a.y / v.y));
      }\n` + s.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.directSpecular = vec3(0.0); reflectedLight.indirectSpecular = vec3(0.0);').replace('#include <opaque_fragment>', `
      { vec3 v = vGw - cameraPosition; float far = length(v); v /= far; vec3 r = vec3(v.x, -v.y, v.z); vec2 h = normalize(r.xz + 1e-5);
        float t = (gY - vGw.y) / max(r.y, 0.03), f = 0.04 + 0.46 * pow(1.0 - r.y, 5.0), sum = 0.0; vec2 p = vGw.xz + r.xz * t;
        float w1 = t * (0.012 + 0.030 * roughnessFactor), w2 = t * (0.035 + 0.16 * roughnessFactor);
        for (int k = 0; k < ${g.nx}; k++) { float x = p.x - gGrid.x - float(k) * gGrid.y;
          ${g.rows.map((z) => `sum += (0.4 * gSpot(vec2(x, p.y - (${z.toFixed(2)})), h, r.y, w1) + 0.9 * gSpot(vec2(x, p.y - (${z.toFixed(2)})), h, r.y, w2));`).join('\n          ')} }
        vec3 add = gSheen + gCol * sum * exp(-far / gFade);
        ${g.body ? `
        vec2 o2 = vGw.yz - gAt.yz, d2 = r.yz; float dd = max(dot(d2, d2), 1e-4), tb = max(-dot(o2, d2) / dd, 0.0); vec2 c2 = o2 + d2 * tb; float q = length(c2), u = (vGw.x + r.x * tb - gAt.x) / gSize.x;
        float R = gSize.y * (0.90 + 0.10 * smoothstep(-1.0, -0.5, u) - 0.34 * smoothstep(0.1, 1.0, u)), b = 0.05 + 0.10 * tb * (0.35 + roughnessFactor);
        float hit = gOn * (1.0 - smoothstep(R - b, R + b, q)) * smoothstep(-1.0 - b * 0.7, -1.0 + b * 0.7, u) * (1.0 - smoothstep(1.0 - b * 0.7, 1.0 + b * 0.7, u));
        float up = (c2.x - d2.x / sqrt(dd) * sqrt(max(R * R - q * q, 0.0))) / R;
        vec3 skin = gShade * mix(0.62, 1.0, smoothstep(-0.95, 0.75, up)) * mix(1.0, 1.5, smoothstep(-0.86, -0.97, u));
        add = mix(add, skin, hit); outgoingLight *= 1.0 - 0.30 * hit;` : ''}
        ${g.man ? `
        { vec2 e = gMan.xy - vGw.xz, u2 = r.xz / max(length(r.xz), 1e-4); float s2 = max(dot(e, u2), 0.0), y = s2 * r.y / max(length(r.xz), 1e-4) / gMan.z, d = length(e - u2 * s2) / gMan.z, bl = 0.02 + 0.10 * y;
          float wd = mix(0.17, 0.26, smoothstep(0.7, 1.0, y)) * (1.0 - 0.55 * smoothstep(1.45, 1.55, y));
          float hm = gManOn * (1.0 - smoothstep(wd - bl, wd + bl, d)) * (1.0 - smoothstep(1.8 - bl, 1.8 + bl, y)) * step(1e-3, s2);
          vec3 who = mix(vec3(0.012, 0.014, 0.02), vec3(0.05, 0.065, 0.085), smoothstep(0.85, 1.0, y)); who = mix(who, vec3(0.75, 0.42, 0.03), smoothstep(1.62, 1.70, y));
          add = mix(add, who, hm); outgoingLight *= 1.0 - 0.38 * hm * exp(-0.7 * y); }` : ''}
        outgoingLight += add * f; }
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `${key}-gloss${g.nx}:${g.rows.join()}${g.body ? 'b' : ''}${g.man ? 'm' : ''}`;
  return m;
}

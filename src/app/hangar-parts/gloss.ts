import { Vector2, Vector3, type MeshStandardMaterial } from 'three';

/**
 * A polished floor that mirrors the room's lamps (and one large body standing over it) without rendering the scene twice: the mirrored view
 * ray is met with the lamps' plane, and each lamp is a soft-edged rectangle there, softer the longer the ray. The lamps are a regular grid,
 * so only the nearest one per row is looked at.
 */
export interface Gloss {
  /** World height of the lamps, their half size (x, z), first x, spacing, count, and the rows' z. */
  y: number; half: [number, number]; x0: number; dx: number; nx: number; rows: number[];
  colour: [number, number, number];
  /** A mirrored ellipsoid: centre and radii (world), its shade seen from below. */
  body?: { at: Vector3; r: Vector3; shade: [number, number, number] };
  /** 0-1: how much of the body shows. */
  bodyOn?: { value: number };
}

export function glossFloor(m: MeshStandardMaterial, g: Gloss): MeshStandardMaterial {
  const before = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (s, r) => {
    before.call(m, s, r);
    Object.assign(s.uniforms, {
      gGrid: { value: new Vector3(g.x0, g.dx, g.nx - 1) }, gHalf: { value: new Vector2(...g.half) }, gY: { value: g.y }, gCol: { value: new Vector3(...g.colour) },
      gAt: { value: g.body?.at ?? new Vector3() }, gR: { value: g.body?.r ?? new Vector3(1, 1, 1) }, gShade: { value: new Vector3(...(g.body?.shade ?? [0, 0, 0])) }, gOn: g.bodyOn ?? { value: 0 },
    });
    s.vertexShader = 'varying vec3 vGw;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vGw = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = `varying vec3 vGw; uniform vec3 gGrid, gCol, gAt, gR, gShade; uniform vec2 gHalf; uniform float gY, gOn;
      float gEdge(float d, float h, float w) { return smoothstep(-w, w, h - abs(d)) * min(1.0, h / w); }\n` + s.fragmentShader.replace('#include <opaque_fragment>', `
      { vec3 v = normalize(vGw - cameraPosition), r = vec3(v.x, -v.y, v.z);
        float t = (gY - vGw.y) / max(r.y, 1e-3), f = 0.045 + 0.75 * pow(1.0 - r.y, 5.0), w = t * (0.020 + 0.10 * roughnessFactor); vec2 p = vGw.xz + r.xz * t;
        float i = clamp(floor((p.x - gGrid.x) / gGrid.y + 0.5), 0.0, gGrid.z), sum = 0.0;
        ${g.rows.map((z) => `sum += gEdge(p.y - ${z.toFixed(2)}, gHalf.y, w * 2.2);`).join('\n        ')}
        sum *= gEdge(p.x - gGrid.x - i * gGrid.y, gHalf.x, w);
        vec3 add = gCol * sum;
        vec3 o = (vGw - gAt) / gR, d = r / gR; float tb = max(-dot(o, d) / dot(d, d), 0.0), q = length(o + d * tb);
        float hit = gOn * (1.0 - smoothstep(0.35, 1.22, q));
        add = mix(add, gShade * (0.7 + 0.5 * smoothstep(0.2, 1.0, q)), hit); outgoingLight = mix(outgoingLight, outgoingLight * 0.72, hit);
        outgoingLight += add * f; }
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `${key}-gloss${g.rows.join()}`;
  return m;
}

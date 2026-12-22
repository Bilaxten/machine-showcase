import { MathUtils, Vector3 } from 'three';
import type { Stage } from '../../stage';

const { smoothstep, lerp, clamp, degToRad } = MathUtils;
/** Yaw (from the machine's middle outwards, 0 = +z, towards +x), tilt (up), log of the distance. */
type Pose = [number, number, number];
type Pair = [number, number];

/** What a room allows, measured with scripts/room-range.mjs: from these views nothing has to be hidden and nothing stands close to the lens. */
export interface RoomRange {
  yaw: Pair;
  /** Tilt (radians, lowest and highest) at a yaw and distance from the aim `t`, with the machine `open` (0 closed, 1 apart: what it hangs on is gone). */
  tilt(yaw: number, dist: number, t: Vector3, open: number): Pair;
  /** Longest distance at a yaw. */
  far(yaw: number, t: Vector3, open: number): number;
}

/** The highest and lowest tilt for a camera between two heights. */
export const between = (low: number, high: number, dist: number, t: Vector3): Pair => [Math.asin(clamp((low - t.y) / dist, -0.8, 0.8)), Math.asin(clamp((high - t.y) / dist, -0.8, 0.8))];
/** How far a camera may stand from `t` at a yaw inside x0..x1, z0..z1. */
export const inside = (yaw: number, t: Vector3, x0: number, x1: number, z0: number, z1: number): number => {
  const s = Math.sin(yaw), c = Math.cos(yaw);
  return Math.min(s ? ((s > 0 ? x1 : x0) - t.x) / s : 1e3, c ? ((c > 0 ? z1 : z0) - t.z) / c : 1e3);
};

/** Width of the soft edge: turning, tilting (radians), zooming (log). */
const SOFT: Pose = [degToRad(16), degToRad(6), 0.16];

/**
 * The visitor's camera in a room. Whatever moves it (drag, pinch, wheel, keys, the glide after a drag, the framing) moves a wish; the picture shows
 * the wish itself in the middle of the range and ever less of it towards an edge, so a drag gets heavier and settles. A wish that only a turn has
 * put out of reach (the camera slides in under the wing) is kept and comes back with the turn.
 */
export class Fence {
  private wish: Pose = [0, 0, 0];
  /** What was drawn last, and what is left of a start outside the range: it fades. */
  private last?: Pose;
  private slack: Pose = [0, 0, 0];
  private aim = new Vector3();
  private lo: Pose = [0, 0, 0];
  private hi: Pose = [0, 0, 0];
  private mid: number;
  private turn = -1;
  private heading = -1;

  constructor(private range: RoomRange) { this.mid = (range.yaw[0] + range.yaw[1]) / 2; }

  private wrap = (yaw: number) => this.mid + MathUtils.euclideanModulo(yaw - this.mid + Math.PI, 2 * Math.PI) - Math.PI;
  private read(cam: Vector3, t: Vector3): Pose {
    const x = cam.x - t.x, y = cam.y - t.y, z = cam.z - t.z, d = Math.hypot(x, y, z) || 1e-3;
    return [this.wrap(Math.atan2(x, z)), Math.asin(clamp(y / d, -1, 1)), Math.log(d)];
  }
  private write(p: Pose, cam: Vector3, t: Vector3) {
    const d = Math.exp(p[2]), h = d * Math.cos(p[1]);
    cam.set(t.x + h * Math.sin(p[0]), t.y + d * Math.sin(p[1]), t.z + h * Math.cos(p[0]));
  }
  /** Sets the edges of one axis; the distance's hang on the yaw, the tilt's on both. */
  private edges(i: number, p: Pose, t: Vector3, open: number, near = 0, far = Infinity) {
    const { range } = this, [a, b] = i === 0 ? range.yaw : i === 2 ? [Math.log(near || 1e-3), Math.log(Math.min(far, range.far(p[0], t, open)))] : range.tilt(p[0], Math.exp(p[2]), t, open);
    this.hi[i] = b; this.lo[i] = Math.min(a, b - 0.01);
  }

  /** Brings a planned pose inside; returns how far outside it was. */
  limit(cam: Vector3, t: Vector3, amount: number, share = 1): number {
    const p = this.read(cam, t), open = opened(amount);
    let out = 0;
    for (const i of [0, 2, 1]) {
      this.edges(i, p, t, open);
      const to = clamp(p[i], this.lo[i], this.hi[i]);
      out += Math.abs(to - p[i]); p[i] += (to - p[i]) * share;
    }
    if (out > 1e-6 && share) this.write(p, cam, t);
    return out;
  }
  /** How far the camera is outside (radians, about); the room waits with showing itself until it is in. */
  outside(stage: Stage): number { return this.limit(stage.camera.position, stage.controls.target, stage.currentAmount?.() ?? 0, 0); }

  /** A flight inside the room turns round the machine at its own height instead of over the top, and keeps to the range on the way. */
  fly(from: { target: Vector3; off: Vector3 }, to: { position: Vector3; target: Vector3 }, e: number, amount: number): { position: Vector3; target: Vector3 } {
    const zero = new Vector3(), a = this.read(from.off, zero), b = this.read(to.position, to.target), target = from.target.clone().lerp(to.target, e), position = new Vector3();
    const share = this.limit(from.off.clone().add(from.target), from.target, amount, 0) > 1e-3 ? e : 1;
    this.write([lerp(a[0], b[0], e), lerp(a[1], b[1], e), Math.log(lerp(Math.exp(a[2]), Math.exp(b[2]), e))], position, target);
    this.limit(position, target, amount, share);
    return { position, target };
  }

  /** The camera was put somewhere on purpose: that is the new wish. */
  place() { this.last = undefined; }

  /** The wish as it is drawn, and back. */
  private soft(i: number, x: number): number {
    const lo = this.lo[i], hi = this.hi[i], w = Math.min(SOFT[i], (hi - lo) / 2);
    return x > hi - w ? hi - w * Math.exp((hi - w - x) / w) : x < lo + w ? lo + w * Math.exp((x - lo - w) / w) : x;
  }
  private hard(i: number, y: number): number {
    const lo = this.lo[i], hi = this.hi[i], w = Math.min(SOFT[i], (hi - lo) / 2);
    return y > hi - w ? hi - w - w * Math.log(Math.max(hi - y, w * 0.02) / w) : y < lo + w ? lo + w + w * Math.log(Math.max(y - lo, w * 0.02) / w) : y;
  }

  /** Once a frame, after everything that moves the camera by hand. */
  step(stage: Stage, dt: number, zooming: boolean) {
    const { camera, controls } = stage, cam = camera.position, t = controls.target, open = opened(stage.currentAmount?.() ?? 0), { wish, slack, last } = this;
    const now = this.read(cam, t), p: Pose = [...now], fade = Math.exp(-dt * 5);
    for (const i of [0, 2, 1]) {
      this.edges(i, p, t, open, controls.minDistance, controls.maxDistance);
      const lo = this.lo[i], hi = this.hi[i], w = Math.min(SOFT[i], (hi - lo) / 2);
      if (!last) {
        wish[i] = now[i] > lo && now[i] < hi ? this.hard(i, now[i]) : now[i];
        slack[i] = now[i] - this.soft(i, wish[i]);
      } else {
        const by = i ? now[i] - last[i] : MathUtils.euclideanModulo(now[0] - last[0] + Math.PI, 2 * Math.PI) - Math.PI, at = this.soft(i, wish[i]);
        // outwards the wish runs ahead (a little: the way back must not start with a dead stretch), inwards the picture follows the hand at once
        if (Math.abs(by) > 1e-7) wish[i] = by > 0 === at > (lo + hi) / 2 ? wish[i] + Math.sign(by) * clamp(by > 0 ? hi + 2 * w - wish[i] : wish[i] - lo + 2 * w, 0, Math.abs(by)) : this.hard(i, clamp(at + by, lo, hi));
        slack[i] = Math.abs(slack[i]) < 1e-5 ? 0 : slack[i] * fade;
      }
      p[i] = this.soft(i, wish[i]) + slack[i];
    }
    if (last) {
      // the wheel zooms to the cursor by moving the aim too: at the end of the zoom the aim rests as well
      const asked = now[2] - last[2], got = p[2] - last[2];
      if (zooming && Math.abs(asked) > 1e-4) t.lerpVectors(this.aim, t, clamp(got / asked, 0, 1));
      this.write(p, cam, t);
      camera.lookAt(t);
    }
    this.last = p; this.aim.copy(t);
  }

  /** The slow turn swings to and fro inside the range: signed share of its speed. */
  swing(dt: number): number {
    const yaw = this.last?.[0] ?? this.mid, [a, b] = this.range.yaw;
    if ((this.heading > 0 ? b - yaw : yaw - a) < SOFT[0] + 0.1) this.heading = -this.heading;
    this.turn += (this.heading - this.turn) * (1 - Math.exp(-dt * 1.2));
    return -this.turn;
  }
}

/** The wing, the pylon and the pipes are gone from 18 % explode on; the range widens after that. */
const opened = (amount: number) => smoothstep(amount, 0.12, 0.36);

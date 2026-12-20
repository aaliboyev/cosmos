/* A moving window on circular orbits, in the non-spinning equatorial frame.
   Each lane has an integer number of cells around the whole planet. Find the
   cells passing the eye, not the other way round. No recentering, integration
   history or float32 dates, even after a seek or crossing longitude zero. */
import { MathUtils, type Vector3 } from 'three';
import { SATURN_RINGS as rings } from '../../data/rings';

const TAU = 2 * Math.PI;
const GM = 37931207.8; // Saturn, km³/s²
export const ringRate = (r: number): number => Math.sqrt(GM / (r * r * r));

// Visual aggregates, exaggerated in size and vertical spread so a free-flight
// camera covering thousands of km/s can actually resolve and cross the layer.
const PITCHES = [40, 8, 1.6];
const REACH = 48;
export const ICE_RANGE = PITCHES[0] * REACH;
const HALF_ROWS = 2 * REACH + 2;
const HALF_COLS = REACH + 3; // include the slight difference between arc and chord
export const MAX_ICE = PITCHES.length * (2 * HALF_ROWS + 1) * (2 * HALF_COLS + 1);

// Integer avalanche hash. A cell's shape, altitude and occupancy travel with it.
function random(id: number): number {
  id = Math.imul(id ^ (id >>> 16), 0x7feb352d);
  id = Math.imul(id ^ (id >>> 15), 0x846ca68b);
  return ((id ^ (id >>> 16)) >>> 0) / 4294967296;
}

type Emit = (x: number, y: number, z: number, size: number, seed: number, albedo: number, light: number, fade: number) => void;

/** Emit eye-relative offsets in km. The same transmission table drives the
    plane, the local population and the shadow on Saturn. */
export function visitIce(eye: Vector3, seconds: number, profile: Uint8Array, sunY: number, emit: Emit) {
  const radius = Math.hypot(eye.x, eye.z);
  if (Math.abs(eye.y) > ICE_RANGE * 1.1 || radius < rings.inner - ICE_RANGE || radius > rings.outer + ICE_RANGE) return;
  const azimuth = Math.atan2(-eye.z, eye.x);
  for (const pitch of PITCHES) {
    const reach = pitch * REACH;
    if (Math.abs(eye.y) > reach * 1.1) continue;
    const center = Math.floor(radius * 2 / pitch);
    for (let row = center - HALF_ROWS; row <= center + HALF_ROWS; row++) {
      const key = Math.imul(row, 0x9e3779b1);
      const r = (row + random(key)) * pitch / 2;
      if (Math.abs(r - radius) >= reach || r < rings.inner || r >= rings.outer) continue;
      let edge = Math.min(r - rings.inner, rings.outer - r);
      for (const g of rings.gaps) edge = Math.min(edge, Math.abs(r - g.center) - g.width / 2);
      if (edge <= 0) continue;

      const i = Math.floor((r - rings.inner) / (rings.outer - rings.inner) * (profile.length / 4)) * 4;
      const opacity = 1 - profile[i + 1] / 255;
      if (!opacity) continue;
      const albedo = profile[i] / 255;
      const tau = -Math.log(Math.max(1 - opacity, 0.01));
      const sunDepth = tau / Math.max(0.035, Math.abs(sunY));
      const coverage = Math.min(1, opacity * 1.85);
      const count = Math.round(TAU * r / pitch);
      const step = TAU / count;
      const phase = (ringRate(r) * seconds) % TAU;
      const lane = (azimuth - phase) / step;
      const first = Math.round(lane) - HALF_COLS;
      for (let j = first; j <= first + 2 * HALF_COLS; j++) {
        const cell = (j % count + count) % count;
        const id = key ^ Math.imul(cell, 0x85ebca6b);
        if (random(id) > coverage) continue;
        const angle = azimuth + (j - lane + 0.85 * (random(id + 1) - 0.5)) * step;
        const x = r * Math.cos(angle) - eye.x;
        const z = -r * Math.sin(angle) - eye.z;
        const height = random(id + 2) + random(id + 3) - 1;
        const y = height * pitch * 1.7 - eye.y;
        const d2 = x * x + y * y + z * z;
        if (d2 >= reach * reach) continue;
        const size = Math.min(edge * 0.65, pitch * (0.067 + 0.39 * random(id + 4) ** 2.5) * (0.62 + 0.58 * opacity));
        const d = Math.sqrt(d2);
        // Reduce the exaggeration directly at the eye. Avoid flying
        // inside a chunk or fading a screen-sized transparent polygon.
        const near = MathUtils.smoothstep(d / size, 0, 6);
        const fade = (1 - MathUtils.smoothstep(d / reach, 0.36, 1)) * MathUtils.smoothstep(d / size, 0, 1.5);
        if (fade < 0.001) continue;
        // Approximate sunlight filtered through the column of ice above this
        // particle. A triangular height distribution gives a quadratic tail.
        const h = height * Math.sign(sunY);
        const column = h > 0 ? 0.5 * (1 - h) ** 2 : 1 - 0.5 * (1 + h) ** 2;
        const light = Math.exp(-sunDepth * column);
        emit(x, y, z, size * near, random(id + 5), albedo, light, fade);
      }
    }
  }
}

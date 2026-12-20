import { Color, Mesh, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { bodyLight } from '../src/orrery/real-light';
import { SATURN_RINGS } from '../src/data/rings';
import { ICE_RANGE, MAX_ICE, ringRate, visitIce } from '../src/orrery/bodies/ring-ice';
import { createRings, ringProfileTexture } from '../src/orrery/bodies/rings';
import { saturnDetail } from '../src/orrery/bodies/saturn-detail';
import { visuals } from '../src/orrery/visuals';

const profile = ringProfileTexture(SATURN_RINGS);
const pixels = profile.image.data as Uint8Array;
const epoch = Date.UTC(2032, 5, 2) / 1000;

function sample(eye: Vector3, seconds = epoch, sunY = 0.4) {
  const points = new Map<number, { p: Vector3; size: number; light: number; fade: number }>();
  visitIce(eye, seconds, pixels, sunY, (x, y, z, size, seed, _, light, fade) => {
    points.set(seed, { p: new Vector3(x, y, z).add(eye), size, light, fade });
  });
  return points;
}

describe('local Saturn ice', () => {
  it('is bounded and fades out at the sampling boundary', () => {
    const eye = new Vector3(106000, 0, 0);
    const points = sample(eye);
    expect(points.size).toBeGreaterThan(10000);
    expect(points.size).toBeLessThanOrEqual(MAX_ICE);
    expect([...points.values()].every(({ p, size, fade }) => {
      const d = p.distanceTo(eye);
      return d < ICE_RANGE && d > size && fade > 0 && fade <= 1 && (d < 0.95 * ICE_RANGE || fade < 0.02);
    })).toBe(true);
    expect(sample(eye.setY(ICE_RANGE * 1.2)).size).toBe(0);
    expect(sample(eye.set(0, 0, 0)).size).toBe(0);
  });

  it('keeps the same cells across a radial step and the ±π seam', () => {
    const left = sample(new Vector3(-128000.1, 125, -0.1));
    const right = sample(new Vector3(-127999.9, 125, 0.1));
    const visible = [...left.entries()].filter(([, point]) => point.fade > 0.5);
    expect(visible.length).toBeGreaterThan(1000);
    expect(visible.every(([key, { p }]) => right.get(key)!.p.distanceTo(p) < 1e-7)).toBe(true);
  });

  it('shears prograde at the Keplerian rate of each lane and reproduces a paused date', () => {
    const eye = new Vector3(106000, 600, 0);
    const before = sample(eye);
    const after = sample(eye, epoch + 1);
    expect(ringRate(100000) / ringRate(125000)).toBeCloseTo(1.25 ** 1.5, 10);
    const axis = new Vector3(0, 1, 0);
    const visible = [...before.entries()].filter(([, point]) => point.fade > 0.5);
    expect(visible.length).toBeGreaterThan(1000);
    expect(visible.every(([seed, { p }]) => {
      const omega = ringRate(Math.hypot(p.x, p.z));
      return after.get(seed)!.p.distanceTo(p.clone().applyAxisAngle(axis, omega)) < 0.0001;
    })).toBe(true);
    expect([...sample(eye)].slice(0, 10)).toEqual([...before].slice(0, 10));
  });

  it('keeps the full irregular silhouettes clear of every gap', () => {
    for (const { center, width } of SATURN_RINGS.gaps) {
      const field = sample(new Vector3(center, 0, 0));
      expect(field.size).toBeGreaterThan(0);
      expect([...field.values()].every(({ p, size }) =>
        Math.abs(Math.hypot(p.x, p.z) - center) >= width / 2 + 1.35 * size)).toBe(true);
    }
  });

  it('thins the Cassini Division and reverses attenuation with the Sun', () => {
    const eye = new Vector3(107000, 150, 0);
    const top = sample(eye);
    const bottom = sample(eye, epoch, -0.4);
    expect(sample(new Vector3(119000, 150, 0)).size).toBeLessThan(top.size / 2);
    expect([...top.entries()].every(([seed, { p, light }]) =>
      (light - bottom.get(seed)!.light) * p.y >= 0)).toBe(true);
  });
});

describe('Saturn detail switch', () => {
  const defaults = visuals.get();
  afterEach(() => visuals.set(defaults));

  it('preserves the original material, allocates locally and reuses one draw across scales', () => {
    const center = new Vector3(335, 5, -86);
    const rings = createRings(SATURN_RINGS, {
      ...bodyLight({ value: 0 }),
      uCenter: { value: center }, uNormal: { value: new Vector3(0, 1, 0) }, uSun: { value: new Vector3() },
      uPlanetR: { value: 1 }, uInner: { value: 1 }, uOuter: { value: 2 }, uTint: { value: new Color() },
      uProfile: { value: profile }, uGain: { value: 1 },
    });
    const { mesh } = rings;
    const original = mesh.material;
    const tilt = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.46);
    const update = saturnDetail(rings, tilt);
    const cam = new PerspectiveCamera(50, 1.7);
    cam.quaternion.copy(tilt);
    function render(radius: number, height: number, speed = 0) {
      mesh.scale.setScalar(radius);
      cam.position.set(128000, height, 0).multiplyScalar(radius / SATURN_RINGS.planetRadiusKm).applyQuaternion(tilt).add(center);
      update(cam, epoch * 1000, speed, 0.25);
    }
    render(4.86, 0);
    expect(mesh.children).toHaveLength(0);
    visuals.set({ ...defaults, ringDetail: true });
    render(4.86, 300000);
    expect(mesh.material).toBe(original);
    render(4.86, 15000);
    expect(mesh.material).not.toBe(original);
    expect(mesh.children).toHaveLength(0);
    render(4.86, 25);
    const ice = mesh.children[0] as Mesh;
    const first = ice.geometry.getAttribute('aIce').array.slice(0, 20);
    expect(first.some(x => x !== 0)).toBe(true);
    render(0.0153, 25);
    expect(ice.geometry.getAttribute('aIce').array.slice(0, 20)).toEqual(first);
    render(0.0153, -25);
    expect(ice.visible).toBe(true);
    render(0.0153, -25, 600);
    expect(ice.visible).toBe(false);
    render(0.0153, -25);
    expect(ice.visible).toBe(true);
    expect(mesh.children).toHaveLength(1);
    visuals.set(defaults);
    render(0.0153, -25);
    expect(ice.visible).toBe(false);
    expect(mesh.material).toBe(original);
  });
});

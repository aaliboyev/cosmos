import { afterEach, describe, expect, it, vi } from 'vitest';
import { Raycaster, Scene, Texture, TextureLoader, Vector3 } from 'three';
import { SUN } from '../src/data/bodies';
import { trueRadius } from '../src/orrery/scale';
import { createSolarActivity, solarRegions } from '../src/orrery/solar-activity';
import { toggles } from '../src/orrery/state';
import { createSun } from '../src/orrery/sun';
import { visuals } from '../src/orrery/visuals';

describe('solar weather', () => {
  it('anchors the loop axis in the tangent plane of each active region', () => {
    const { centers, axes, update } = solarRegions();
    for (const day of [-365000, -0.1, 0, 9876, 365000]) {
      update(day);
      centers.forEach((center, i) => {
        const normal = new Vector3().copy(center);
        const axis = new Vector3().copy(axes[i]);
        expect(normal.length()).toBeCloseTo(1);
        expect(normal.dot(axis)).toBeCloseTo(0);
        expect(axis.length()).toBeGreaterThan(0);
        expect(center.w).toBeGreaterThanOrEqual(0);
        expect(center.w).toBeLessThanOrEqual(1);
      });
    }
  });

  it('heats the footpoints before a front expands and fades away', () => {
    const { axes, motion, update } = solarRegions();
    // The first region peaks 46% into its first 14-day lifetime.
    const peak = 14 * 0.46;
    update(peak - 0.1);
    expect(axes[0].w).toBe(0);
    expect(motion[0].y).toBe(0);
    update(peak);
    expect(axes[0].w).toBeCloseTo(1);
    update(peak + 0.1);
    const early = motion[0].y;
    expect(early).toBeGreaterThan(0);
    update(peak + 0.4);
    expect(axes[0].w).toBe(0);
    expect(motion[0].y).toBeGreaterThan(early);
    update(peak + 1);
    expect(motion[0].y).toBe(0);
    // The same region's next flare has no ejection.
    const next = 14 * (1 + 0.46 + 0.13 * Math.sin(2.4));
    update(next + 0.05);
    expect(axes[0].w).toBeGreaterThan(0);
    expect(motion[0].y).toBe(0);
  });

  it('replays the same spots, plasma and corona after a pause, reversal or seek', () => {
    const { uniforms, corona, plasma, update } = createSolarActivity();
    const at = (days: number) => {
      update(true, days);
      return structuredClone([uniforms, corona.material.uniforms, plasma.material.uniforms]);
    };
    const first = at(6.7);
    expect(at(6.7)).toEqual(first);
    expect(at(6.8)).not.toEqual(first);
    expect(at(6.7)).toEqual(first);
    at(-30000);
    update(false, 1234);
    expect(at(6.7)).toEqual(first);
  });
});

describe('solar mesh', () => {
  const initial = visuals.get(), view = toggles.get();
  afterEach(() => {
    visuals.set(initial);
    toggles.set(view);
    vi.restoreAllMocks();
  });

  it.each([false, true])('keeps the disk, light and picking intact (true scale %s)', trueScale => {
    vi.spyOn(TextureLoader.prototype, 'load').mockReturnValue(new Texture());
    toggles.set({ ...view, trueScale });
    const { mesh, light, update } = createSun(new Scene(), { value: 0 });
    const pos = new Vector3(24, -2, 51);
    const radius = trueScale ? trueRadius(SUN.radiusKm) : SUN.visR;
    const draw = () => {
      update(pos, 0, 0, 6.7);
      mesh.updateMatrixWorld();
    };
    draw();
    const orientation = mesh.quaternion.clone(), intensity = light.intensity;
    expect(mesh.children.every(child => !child.visible)).toBe(true);
    visuals.set({ ...initial, solarActivity: true });
    draw();
    expect(mesh.children).toHaveLength(2);
    for (const child of mesh.children) {
      expect(child.visible).toBe(true);
      expect(child.matrixWorld).toEqual(mesh.matrixWorld);
    }
    expect(mesh.scale.x).toBe(radius);
    expect(mesh.quaternion.equals(orientation)).toBe(true);
    expect(light.position).toEqual(pos);
    expect(light.intensity).toBe(intensity);
    const ray = new Raycaster(pos.clone().add(new Vector3(1.2 * radius, 0, 5 * radius)), new Vector3(0, 0, -1));
    expect(ray.intersectObject(mesh)).toHaveLength(0);
    ray.ray.origin.x = pos.x;
    expect(ray.intersectObject(mesh)[0].object).toBe(mesh);
    visuals.set(initial);
    draw();
    expect(mesh.children.every(child => !child.visible)).toBe(true);
  });
});

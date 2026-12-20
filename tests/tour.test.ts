import { PerspectiveCamera, Vector3 } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { BODIES, SUN } from '../src/data/bodies';
import { EVENTS } from '../src/data/events';
import { trueRadius } from '../src/orrery/scale';
import { actions, activeEvent, cameraMode, selected, sim, toggles } from '../src/orrery/state';
import { createTourCamera } from '../src/orrery/tour/camera';
import { advanceTour, exitTour, FADE_SECONDS, pauseTour, SHOT_SECONDS, skipStop, startTour, STOPS, tour } from '../src/orrery/tour/playback';
import type { RigBody } from '../src/shared/camera';

describe('tour playback', () => {
  const defaults = toggles.get(), clock = sim.get();
  afterEach(() => {
    exitTour();
    toggles.set(defaults);
    sim.set(clock);
    actions.release();
    actions.setCameraMode('orbit');
  });

  it('preserves an event, free camera, scale, lighting and drift through cancellation', () => {
    const view = { ...defaults, trueScale: true, realLight: true, drift: true, shadows: true, constellations: true };
    toggles.set(view);
    actions.showEvent(EVENTS[0]);
    actions.setCameraMode('free');
    const before = sim.get();
    startTour();
    advanceTour(3);
    expect(toggles.get()).toEqual({ trueScale: true, realLight: true, drift: true, orbits: false, labels: false, shadows: false, constellations: false, belts: false });
    exitTour();
    expect(tour.get()).toBeNull();
    expect(toggles.get()).toBe(view);
    expect(sim.get()).toBe(before);
    expect(activeEvent.get()).toBe(EVENTS[0]);
    expect(selected.get()?.name).toBe(EVENTS[0].focus);
    expect(cameraMode.get()).toBe('free');
  });

  it('automatically visits each stop, carries frame overrun and restores the view', () => {
    startTour();
    expect(advanceTour(SHOT_SECONDS + 0.02)?.elapsed).toBeCloseTo(0.02);
    for (let i = 1; i < STOPS.length; i++) {
      expect(tour.get()?.index).toBe(i);
      advanceTour(SHOT_SECONDS);
    }
    expect(tour.get()).toBeNull();
    expect(toggles.get()).toBe(defaults);
  });

  it('holds a visible frame while paused, including on a manual change of stop', () => {
    startTour();
    skipStop(-1);
    pauseTour();
    expect(advanceTour(2)).toMatchObject({ elapsed: FADE_SECONDS, index: 0 });
    skipStop(1);
    expect(advanceTour(2)).toMatchObject({ elapsed: FADE_SECONDS, index: 1 });
    pauseTour();
    expect(advanceTour(2)?.elapsed).toBe(FADE_SECONDS + 2);
  });

  it('returns after a solo shot even when the first destination was chosen', () => {
    startTour(0);
    skipStop(1);
    expect(tour.get()?.index).toBe(0);
    expect(advanceTour(SHOT_SECONDS)).toBeNull();
    expect(toggles.get()).toBe(defaults);
  });
});

describe('tour framing', () => {
  const camera = new PerspectiveCamera(50, 1, 1e-5, 1e7);
  camera.position.set(0, 130, 210);

  function bodies(trueScale: boolean) {
    return Object.fromEntries([SUN, ...BODIES].map(b => {
      const radius = trueScale ? trueRadius(b.radiusKm) : b.visR;
      const body: RigBody = {
        name: b.name, radius: () => radius, radiusKm: b.radiusKm,
        frameRadius: () => radius * (b.name === 'Saturn' ? 2.45 : 1),
        position: new Vector3(300, -70, b.isSun ? 100 : -100),
        pole: out => out.set(0, 1, 0),
      };
      return [b.name, body];
    }));
  }

  it.each([false, true])('keeps every subject in frame at both aspect ratios (true scale: %s)', real => {
    const scene = bodies(real);
    const frame = createTourCamera(scene);
    for (const aspect of [0.45, 1.78]) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      STOPS.forEach(({ name }, index) => {
        const body = scene[name];
        for (const elapsed of [0, 4, 8, 12, 16]) {
          const view = frame(camera, { elapsed, index, solo: false, paused: false }, false);
          view.updateMatrixWorld();
          const center = body.position.clone().project(view);
          const d = view.position.distanceTo(body.position);
          const ratio = body.frameRadius!() / d;
          const halfWidth = Math.tan(Math.asin(ratio)) / Math.tan(view.fov * Math.PI / 360) / aspect;
          expect(Math.abs(center.x) + halfWidth).toBeLessThan(1);
          expect(Math.abs(center.y)).toBeLessThan(0.1);
          expect(halfWidth * Math.max(1, aspect)).toBeGreaterThan(0.4);
        }
      });
    }
    expect(camera.position.toArray()).toEqual([0, 130, 210]);
    expect(camera.quaternion.toArray()).toEqual([0, 0, 0, 1]);
  });

  it('uses one stationary composition per stop with reduced motion', () => {
    const frame = createTourCamera(bodies(true));
    const shot = { index: 3, elapsed: 0, solo: true, paused: false };
    const start = frame(camera, shot, true).clone();
    shot.elapsed = 13;
    const end = frame(camera, shot, true);
    expect(end.position).toEqual(start.position);
    expect(end.quaternion.toArray()).toEqual(start.quaternion.toArray());
    expect(frame(camera, shot, false).position).not.toEqual(start.position);
  });
});

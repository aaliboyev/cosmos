import { afterEach, describe, expect, it, vi } from 'vitest';
import { PerspectiveCamera, Scene, Texture, TextureLoader, Vector3 } from 'three';
import { AU_KM, bodyPosAU, elementsAt } from '../src/physics/ephemeris';
import { lunarPosKm } from '../src/physics/moon';
import { createPlanets } from '../src/orrery/planets';
import { bodyLight, createLightMeter, reflectedFraction, solarIrradiance, visibleSun } from '../src/orrery/real-light';
import { actions, toggles } from '../src/orrery/state';

const defaults = toggles.get();
afterEach(() => {
  toggles.set(defaults);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Real light', () => {
  it('defaults off and switches independently of True scale', () => {
    expect(defaults.realLight).toBe(false);
    actions.toggle('realLight');
    expect(toggles.get()).toEqual({ ...defaults, realLight: true });
    actions.toggle('trueScale');
    expect(toggles.get().realLight).toBe(true);
    actions.toggle('realLight');
    expect(toggles.get()).toEqual({ ...defaults, trueScale: true });
  });

  it('matches incident sunlight at the orbital semimajor axes before exposure', () => {
    expect(solarIrradiance(elementsAt('Earth', 0).a)).toBe(1);
    expect(solarIrradiance(elementsAt('Jupiter', 0).a)).toBeCloseTo(0.03694, 5);
    expect(solarIrradiance(elementsAt('Neptune', 0).a)).toBeCloseTo(0.001106, 6);
  });

  it('keeps physical lighting on planets, rings and moons through rescaling and drift', () => {
    // Run the actual frame update without decoding maps or drawing marker sprites.
    vi.spyOn(TextureLoader.prototype, 'load').mockReturnValue(new Texture());
    vi.stubGlobal('Image', class {});
    vi.stubGlobal('innerHeight', 720);
    vi.stubGlobal('document', { createElement: () => ({
      getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }),
    }) });
    const planets = createPlanets(new Scene(), { value: 1 });
    const { Earth, Saturn } = planets.byName;
    const moon = Earth.moonSystem.spheres[0];
    const frame = { T: 0, time: Date.UTC(2000, 0, 1, 12), dt: 0, dtDays: 0, speed: 0, camera: new PerspectiveCamera() };
    const p = bodyPosAU('Earth', 0), m = lunarPosKm(0);
    const moonAU = Math.hypot(p.x + m.x / AU_KM, p.y + m.y / AU_KM, p.z + m.z / AU_KM);
    for (const trueScale of [false, true]) {
      toggles.set({ ...defaults, realLight: true, trueScale });
      for (const sunPos of [new Vector3(), new Vector3(-720, 3700, 900)]) {
        planets.update({ ...frame, sunPos });
        for (const body of planets.list) expect(body.light.uSolar.value).toBeCloseTo(1 / body.au ** 2, 12);
        expect(Saturn.rings!.uniforms.uSolar).toBe(Saturn.light.uSolar);
        expect(moon.light.uSolar.value).toBeCloseTo(1 / moonAU ** 2, 12);
        expect(moon.light.uBounceDir.value.dot(moon.offsetKm)).toBeCloseTo(-moon.distKm);
        expect(Earth.moonLight!.intensity).toBe(0);
      }
    }
    actions.toggle('realLight');
    planets.update({ ...frame, sunPos: new Vector3() });
    expect(Earth.moonLight!.intensity).toBeGreaterThan(0);
  });

  it('dims Earthshine with phase and the square of the physical lunar distance', () => {
    const shine = (cos: number, km = 384400) => reflectedFraction('Earth', 6371, km, cos);
    expect(shine(1)).toBeCloseTo(0.000118, 6);
    expect(shine(0)).toBeCloseTo(shine(1) / Math.PI, 10);
    expect(shine(-1)).toBeCloseTo(0, 10);
    expect(shine(1, 2 * 384400)).toBeCloseTo(shine(1) / 4, 10);
  });
});

describe('camera response', () => {
  const camera = new PerspectiveCamera();
  function setup() {
    const meter = createLightMeter();
    const light = bodyLight(meter.exposure);
    const body = { position: new Vector3(0, 0, -5), radius: () => 1, light };
    return { meter, body, light };
  }

  it('distinguishes partial, annular and total occultation and ignores bodies behind the Sun', () => {
    const { meter, body } = setup();
    expect(visibleSun(1, 1, 1)).toBeCloseTo(1 / 3 + Math.sqrt(3) / (2 * Math.PI), 9);
    expect(visibleSun(1, 0.5, 0)).toBeCloseTo(0.75);
    expect(meter.update(true, 0, camera, new Vector3(0, 0, -10), 1, [body])).toBe(0);
    expect(meter.glare[0].w).toBe(0);
    expect(meter.update(true, 0, camera, new Vector3(0, 0, -3), 1, [body])).toBeGreaterThan(0);
  });

  it('adapts gradually in real seconds, retaining differences and clearing gain and glare when off', () => {
    const { meter, body, light } = setup();
    const step = (dt: number, enabled = true) => meter.update(enabled, dt, camera, new Vector3(0, 0, 10), 1, [body]);
    light.uSolar.value = solarIrradiance(30);
    step(0.1);
    const early = meter.exposure.value;
    expect(early).toBeGreaterThan(1);
    step(5);
    expect(meter.exposure.value).toBeGreaterThan(early);
    expect(meter.exposure.value * light.uSolar.value).toBeLessThan(0.1);
    expect(step(0, false)).toBe(1);
    expect(meter.exposure.value).toBe(0);
    expect(meter.glare.map(g => g.w)).toEqual([0, 0]);
  });
});

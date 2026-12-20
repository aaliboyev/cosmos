import { afterEach, describe, expect, it } from 'vitest';
import { ClampToEdgeWrapping, MeshStandardMaterial, RepeatWrapping, ShaderLib, Texture, Vector3, type WebGLRenderer } from 'three';
import { createGiantWeather } from '../src/orrery/bodies/giant-weather';
import { bodyLight } from '../src/orrery/real-light';
import { patchSurface } from '../src/orrery/bodies/surface';
import { visuals } from '../src/orrery/visuals';

const toggle = (giantWeather: boolean) => visuals.update(v => ({ ...v, giantWeather }));
afterEach(() => toggle(false));

// Exercise the same shader hooks as the renderer on Three's real standard shader.
function surface() {
  const map = new Texture();
  const mat = new MeshStandardMaterial({ map });
  patchSurface(mat, { light: bodyLight({ value: 0 }), sun: { value: new Vector3() }, limb: 0.5 });
  const compile = () => {
    const shader = { ...ShaderLib.standard, uniforms: {} } as Parameters<typeof mat.onBeforeCompile>[0];
    mat.onBeforeCompile(shader, {} as WebGLRenderer);
    return shader;
  };
  return { mat, map, compile };
}

it('leaves the other planets alone', () => {
  const { mat } = surface();
  const hook = mat.onBeforeCompile;
  expect(createGiantWeather('Neptune', mat)).toBeUndefined();
  expect(mat.onBeforeCompile).toBe(hook);
});

describe.each(['Jupiter', 'Saturn'])('%s weather', name => {
  it('restores the original shader, program key and sampler after toggling', () => {
    const { mat, map, compile } = surface();
    const original = compile();
    const key = mat.customProgramCacheKey();
    const update = createGiantWeather(name, mat)!;
    update(0, 300);
    expect(compile().fragmentShader).toBe(original.fragmentShader);
    toggle(true);
    update(0, 10);
    expect(mat.customProgramCacheKey()).toBe(key);
    update(0, 300);
    const active = compile();
    expect(active.fragmentShader).toContain('cloudDeck(vMapUv');
    expect(active.fragmentShader).toContain('outgoingLight *= mix(uLimb');
    expect(active.fragmentShader.includes('#define SATURN')).toBe(name === 'Saturn');
    expect(mat.customProgramCacheKey()).not.toBe(key);
    expect(map.wrapS).toBe(RepeatWrapping);
    expect(map.wrapT).toBe(ClampToEdgeWrapping);
    const version = mat.version;
    update(1, 2);
    expect(mat.version).toBe(version);
    toggle(false);
    update(1, 300);
    expect(mat.customProgramCacheKey()).toBe(key);
    expect(map.wrapS).toBe(ClampToEdgeWrapping);
    expect(compile().fragmentShader).toBe(original.fragmentShader);
    expect(compile().vertexShader).toBe(original.vertexShader);
  });

  it('fades by projected size and recovers the exact phase after seeking or zooming', () => {
    const { mat, compile } = surface();
    const update = createGiantWeather(name, mat)!;
    toggle(true);
    const day = -100000.125;
    update(day, 240);
    const { uWeather, uFlash } = compile().uniforms;
    const phase = uWeather.value.clone(), storm = uFlash.value.clone();
    expect(phase.w).toBe(1);
    expect(phase.x).toBeGreaterThanOrEqual(0);
    expect(phase.x).toBeLessThan(1);
    update(day + 1 / 24, 240);
    expect(uWeather.value.x).not.toBe(phase.x);
    update(200000, 100);
    expect(uWeather.value.w).toBeGreaterThan(0);
    expect(uWeather.value.w).toBeLessThan(1);
    update(200001, 20);
    expect(uWeather.value.w).toBe(0);
    update(day, 240);
    expect(uWeather.value).toEqual(phase);
    expect(uFlash.value).toEqual(storm);
  });

  it('keeps lightning intermittent, bounded and repeatable at the same date', () => {
    const { mat, compile } = surface();
    const update = createGiantWeather(name, mat)!;
    toggle(true);
    update(0, 250);
    const { uFlash } = compile().uniforms;
    let active = 0;
    for (let minute = -720; minute < 720; minute++) {
      update(minute / 1440, 250);
      if (!uFlash.value.z) continue;
      active++;
      const pulse = uFlash.value.clone();
      expect(pulse.z).toBeGreaterThan(0);
      expect(pulse.z).toBeLessThanOrEqual(1);
      update(0, 250);
      update(minute / 1440, 250);
      expect(uFlash.value).toEqual(pulse);
    }
    expect(active).toBeGreaterThan(0);
    expect(active).toBeLessThan(1440 * 0.05);
  });
});

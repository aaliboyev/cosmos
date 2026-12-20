import {
  Color, Group, Mesh, MeshLambertMaterial, MeshPhongMaterial, ShaderLib, SphereGeometry, Texture, Vector3,
  type Material, type ShaderMaterial, type WebGLRenderer,
} from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { setupLivingEarth } from '../src/orrery/bodies/earth/living-earth';
import { CLOUD_RADIUS, setWeatherTime, weatherClock } from '../src/orrery/bodies/earth/weather';
import { eclipseUniforms } from '../src/orrery/bodies/eclipse';
import { patchSurface } from '../src/orrery/bodies/surface';
import { bodyLight } from '../src/orrery/real-light';
import { visuals } from '../src/orrery/visuals';

const enable = (livingEarth: boolean) => visuals.update(v => ({ ...v, livingEarth }));
afterEach(() => enable(false));

function fixture() {
  const sun = { value: new Vector3(10, -5, 2) };
  const orbit = new Group(), tilt = new Group();
  orbit.position.set(38, 0, 12);
  tilt.rotation.x = 0.41;
  const sphere = new SphereGeometry();
  const surface = new MeshPhongMaterial({ map: new Texture(), specularMap: new Texture(), normalMap: new Texture() });
  const mesh = new Mesh(sphere, surface);
  mesh.rotation.y = 0.8;
  const clouds = new Mesh(sphere, new MeshLambertMaterial({ map: new Texture() }));
  const shell = new Mesh(sphere);
  orbit.add(tilt);
  tilt.add(mesh);
  mesh.add(clouds, shell);
  const eclipse = eclipseUniforms(1737.4, new Color(0), 1, 0.75);
  const night = { map: new Texture(), gain: 1.6 };
  const light = bodyLight({ value: 0 });
  patchSurface(surface, { sun, eclipse, night, light });
  patchSurface(clouds.material, { sun, eclipse, light });
  const update = setupLivingEarth(mesh, clouds, shell, sun, eclipse, light);
  return { mesh, sphere, surface, clouds, shell, sun, eclipse, night, update };
}

// Run the hooks on Three's actual shader sources so moved insertion points fail here.
function patched(material: Material, name: 'phong' | 'lambert') {
  const shader = { ...ShaderLib[name], uniforms: {} } as Parameters<Material['onBeforeCompile']>[0];
  material.onBeforeCompile(shader, {} as WebGLRenderer);
  return shader;
}

describe('living Earth', () => {
  it('allocates layers on demand, follows the marked map and restores the original objects', () => {
    const { mesh, sphere, surface, clouds, shell, update } = fixture();
    update(0);
    expect(mesh.children).toEqual([clouds, shell]);
    enable(true);
    update(1);
    const enhanced = mesh.material;
    expect(enhanced).not.toBe(surface);
    expect(enhanced.specularMap).toBe(surface.specularMap);
    expect(enhanced.normalMap).toBe(surface.normalMap);
    expect(clouds.visible || shell.visible).toBe(false);
    surface.map = new Texture();
    update(1);
    expect(enhanced.map).toBe(surface.map);
    enable(false);
    update(2);
    expect(mesh.material).toBe(surface);
    expect(mesh.geometry).toBe(sphere);
    expect(mesh.children).toEqual([clouds, shell]);
    expect(clouds.visible && shell.visible).toBe(true);
    enable(true);
    update(3);
    expect(mesh.material).toBe(enhanced);
    expect(mesh.children).toHaveLength(4);
  });

  it('shares the live weather and eclipse across the ground, clouds and atmosphere', () => {
    const { mesh, night, clouds, eclipse, update } = fixture();
    enable(true);
    update(100);
    const weather = mesh.children[2] as Mesh;
    const air = (mesh.children[3] as Mesh<SphereGeometry, ShaderMaterial>).material;
    const ground = patched(mesh.material, 'phong');
    const sky = patched(weather.material as Material, 'lambert');
    expect(ground.uniforms.uNight.value).toBe(night.map);
    expect(ground.uniforms.uClouds.value).toBe(clouds.material.map);
    expect(ground.uniforms.uWind).toBe(sky.uniforms.uWind);
    expect(ground.uniforms.uLocalSun).toBe(air.uniforms.uLocalSun);
    expect(weather.scale.x).toBe(CLOUD_RADIUS);
    expect(ground.fragmentShader).toContain('float shadow = coverage(');
    expect(sky.fragmentShader).toContain('float density = coverage(');
    for (const shader of [ground, sky, air]) {
      expect(shader.uniforms.uEclRecv).toBe(eclipse.uEclRecv);
      expect(shader.fragmentShader).toContain('sunVisible(v');
    }
  });

  it.each([2.15, 0.00162])('traces toward the Sun in the rotating frame at radius %f', radius => {
    const { mesh, sun, update } = fixture();
    mesh.scale.set(radius, radius * 0.99665, radius);
    enable(true);
    update(0);
    const { uLocalSun } = patched(mesh.material, 'phong').uniforms;
    for (const day of [0, 1]) {
      mesh.rotation.y += 1.2;
      sun.value.z -= 13;
      update(day);
      const world = mesh.localToWorld(uLocalSun.value.clone());
      expect(world.distanceTo(sun.value)).toBeLessThan(1e-10);
    }
  });

  it('replays sub-second flashes and wind exactly across pause, rewind and long seeks', () => {
    const clock = weatherClock();
    const sample = (days: number) => {
      setWeatherTime(clock, days);
      return [...clock.uWind.value, clock.uAurora.value, ...clock.uStorm.value];
    };
    const time = 365000 + 1.25 / 86400;
    const frame = sample(time);
    expect(sample(time)).toEqual(frame);
    expect(frame[5]).toBeCloseTo(1.25, 4);
    expect(sample(time + 0.1 / 86400)[5]).toBeCloseTo(1.35, 4);
    const past = sample(-0.5 / 86400);
    expect(past[5]).toBeCloseTo(5.5);
    expect(past[0]).toBeGreaterThan(0.99);
    expect(sample(time)).toEqual(frame);
  });
});

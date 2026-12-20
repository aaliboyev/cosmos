import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Group, Texture, TextureLoader, Vector3 } from 'three';
import { createMoonSystem } from '../src/orrery/bodies/moons';
import { visuals } from '../src/orrery/visuals';

const setMaps = (moonSurfaces: boolean) => visuals.update(v => ({ ...v, moonSurfaces }));
const epoch = 2451545;

function system(parent: string) {
  const group = new Group();
  group.position.set(56, -2, 133);
  const system = createMoonSystem(parent, group, { value: new Vector3() }, { value: 0 });
  const update = (days = 0, trueScale = false) =>
    system.update(epoch + days, days / 36525, group.position, new Vector3(1, 0, 0), 50000, 2, trueScale, false);
  const moon = (name: string) => system.spheres.find(m => m.name === name)!;
  return { update, moon };
}

beforeEach(() => {
  vi.spyOn(TextureLoader.prototype, 'load').mockImplementation(url => {
    const texture = new Texture<HTMLImageElement>();
    texture.name = url;
    return texture;
  });
});
afterEach(() => {
  setMaps(false);
  vi.restoreAllMocks();
});

describe('optional spacecraft maps', () => {
  it('loads distinct maps on demand and restores the original surface without reloading', () => {
    const { update, moon } = system('Jupiter');
    const io = moon('Io').mesh;
    update();
    const { map, bumpMap } = io.material;
    const color = io.material.color.clone(), rotation = io.quaternion.clone();
    expect(map).toBe(moon('Europa').mesh.material.map);
    expect(map).toBe(bumpMap);
    vi.mocked(TextureLoader.prototype.load).mockClear();
    setMaps(true);
    update();
    const maps = ['Io', 'Europa', 'Ganymede', 'Callisto'].map(name => moon(name).mesh.material.map);
    expect(new Set(maps.map(map => map?.name)).size).toBe(4);
    expect(maps).not.toContain(map);
    expect(io.material.bumpMap).toBeNull();
    setMaps(false);
    update();
    expect(io.material.map).toBe(map);
    expect(io.material.bumpMap).toBe(bumpMap);
    expect(io.material.color).toEqual(color);
    expect(io.quaternion.equals(rotation)).toBe(true);
    setMaps(true);
    update();
    expect(io.material.map).toBe(maps[0]);
    expect(TextureLoader.prototype.load).toHaveBeenCalledTimes(4);
  });

  it('preserves the lunar eclipse material, Titan haze and unmapped moons', () => {
    const earth = system('Earth'), saturn = system('Saturn');
    const lunar = earth.moon('Moon'), titan = saturn.moon('Titan').mesh;
    const original = lunar.mesh.material.map, haze = titan.children[0], limb = titan.material.onBeforeCompile;
    const ice = saturn.moon('Enceladus').mesh;
    expect(titan.material.map).toBeNull();
    setMaps(true);
    earth.update();
    saturn.update();
    expect(lunar.mesh.material.map).toBe(original);
    expect(lunar.eclipse).not.toBeNull();
    expect(saturn.moon('Pan').mesh.material.map).toBe(original);
    expect(titan.material.map).toBeTruthy();
    expect(titan.children[0]).toBe(haze);
    expect(titan.material.onBeforeCompile).toBe(limb);
    expect(ice.children[0].visible).toBe(true);
    setMaps(false);
    saturn.update();
    expect(ice.children[0].visible).toBe(false);
    expect(titan.material.map).toBeNull();
  });

  it.each([
    ['Jupiter', 'Europa'], ['Saturn', 'Titan'], ['Saturn', 'Enceladus'],
    ['Uranus', 'Miranda'], ['Neptune', 'Triton'], ['Pluto', 'Charon'],
  ])('keeps zero longitude facing %s and a stable map pole on %s', (parent, name) => {
    const { update, moon } = system(parent);
    const m = moon(name);
    setMaps(true);
    update();
    const pole = m.mesh.up.clone();
    expect(m.mesh.material.map).toBeTruthy();
    expect(m.mesh.material.bumpMap).toBeNull();
    expect(Math.sign(pole.y)).toBe(name === 'Charon' ? -1 : 1);
    for (const trueScale of [false, true]) {
      for (const fraction of [0, 0.25, 0.5, 0.75]) {
        update(fraction * m.elements!.periodDays, trueScale);
        const { quaternion } = m.mesh;
        const nearSide = new Vector3(1, 0, 0).applyQuaternion(quaternion);
        const north = new Vector3(0, 1, 0).applyQuaternion(quaternion);
        expect(nearSide.dot(m.offsetKm.clone().normalize())).toBeCloseTo(-1, 10);
        expect(north.dot(pole)).toBeCloseTo(1, 10);
      }
    }
  });
});

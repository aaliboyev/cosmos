import { Group, InstancedMesh, Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { generatePopulation, positionAt } from '../src/physics/belt';
import { bodyPosAU } from '../src/physics/ephemeris';
import { DEG, centuries, julianDate } from '../src/physics/time';
import { AU_SCENE, distScene } from '../src/orrery/scale';
import { ENCKE, ENCKE_EVENT, PERIOD, PERIHELION, cometFrame, enckeAt } from '../src/orrery/sky/encke';
import { activeShower, createMeteors, meteorPath } from '../src/orrery/sky/meteors';
import { createRocks, ROCK_SIZE } from '../src/orrery/sky/rocks';
import { actions, selected, toggles } from '../src/orrery/state';
import { visuals } from '../src/orrery/visuals';

const defaults = visuals.get(), view = toggles.get();
afterEach(() => {
  actions.release();
  visuals.set(defaults);
  toggles.set(view);
});

describe('2P/Encke', () => {
  it('can only be targeted with sky detail on', () => {
    actions.focus(ENCKE.name);
    expect(selected.get()).toBeNull();
    visuals.set({ ...defaults, skyDetail: true });
    actions.focus(ENCKE_EVENT.focus);
    expect(selected.get()).toBe(ENCKE);
  });

  it('matches JPL apsides, ascending node and inclination, closing after one period', () => {
    const p = enckeAt(PERIHELION);
    expect(p.length()).toBeCloseTo(0.339206398, 7);
    expect(enckeAt(PERIHELION + PERIOD / 2).length()).toBeCloseTo(4.097224919, 7);
    expect(p.distanceTo(enckeAt(PERIHELION + PERIOD))).toBeLessThan(1e-8);
    expect(enckeAt(julianDate(Date.parse(ENCKE_EVENT.time))).length()).toBeCloseTo(p.length(), 6);
    const normal = p.cross(enckeAt(PERIHELION + 1)).normalize();
    expect(Math.acos(normal.y) / DEG).toBeCloseTo(11.34278, 5);
    expect(360 + Math.atan2(normal.x, normal.z) / DEG).toBeCloseTo(334.013515, 5);
  });

  it('points ions outward and curves dust against motion, inbound and outbound', () => {
    const radial = new Vector3(), trailing = new Vector3();
    for (const days of [-35, 35]) {
      const jd = PERIHELION + days;
      const { activity } = cometFrame((jd - 2440587.5) * 86400000, radial, trailing);
      expect(activity).toBeGreaterThan(0.7);
      expect(radial.dot(enckeAt(jd).normalize())).toBeCloseTo(1, 8);
      expect(trailing.dot(radial)).toBeCloseTo(0, 8);
      expect(trailing.dot(enckeAt(jd + 0.01).sub(enckeAt(jd)))).toBeLessThan(0);
    }
    expect(cometFrame((PERIHELION + PERIOD / 2 - 2440587.5) * 86400000, radial, trailing).activity).toBeLessThan(0.02);
  });
});

describe('atmospheric showers', () => {
  it('peaks around the Perseids and Geminids and stays quiet between showers', () => {
    const peak = (month: number, day: number) => {
      const p = bodyPosAU('Earth', centuries(Date.UTC(2026, month - 1, day, 12)));
      return activeShower(Math.atan2(-p.y, -p.x) / DEG)?.shower.name;
    };
    expect(peak(8, 12)).toBe('Perseids');
    expect(peak(12, 14)).toBe('Geminids');
    expect(peak(6, 1)).toBeUndefined();
  });

  it('travels away from the radiant and stays above the surface', () => {
    const start = new Vector3(), end = new Vector3(), radiant = new Vector3(1, 2, 3).normalize();
    meteorPath(radiant, 0.7, start, end);
    expect(end.length()).toBeGreaterThan(1.01);
    expect(start.length()).toBeLessThan(1.021);
    expect(start.length()).toBeGreaterThan(end.length());
    expect(end.clone().sub(start).normalize().dot(radiant)).toBeCloseTo(-1);
  });

  it('responds to proximity and drift, freezing when paused', () => {
    const group = new Group(), camera = new PerspectiveCamera();
    const draw = createMeteors(group);
    const sun = new Vector3(190, -44, 50);
    const earth = sun.clone().add(new Vector3(-Math.cos(140 * DEG), 0, Math.sin(140 * DEG)).multiplyScalar(AU_SCENE));
    camera.position.copy(earth).addScalar(2);
    draw(camera, earth, 1, sun, 0.3, 1);
    expect(group.children[0].visible).toBe(true);
    draw(camera, earth, 1, sun, 1, 0);
    expect(group.children[0].visible).toBe(true);
    draw(camera, earth, 0.001, sun, 0, 0);
    expect(group.children[0].visible).toBe(false);
  });
});

it.each([false, true])('resolves rotating rocks on the original belt orbits (true scale %s)', trueScale => {
  toggles.set({ ...view, trueScale });
  const pop = generatePopulation(), group = new Group(), camera = new PerspectiveCamera();
  const draw = createRocks(group, pop, new Float32Array(pop.count * 3), { value: 0 });
  const i = pop.size.findIndex(size => size >= ROCK_SIZE);
  const sun = new Vector3(5, 2, 3);
  function matrixAt(days: number) {
    const [x, y, z] = positionAt(pop, i, days);
    const p = new Vector3(x, z, -y);
    p.setLength(distScene(p.length()));
    camera.position.copy(sun).add(p);
    draw(camera, Date.UTC(2000, 0, 1, 12) + days * 86400000, sun, 800);
    const mesh = group.children[0] as InstancedMesh;
    expect(mesh.visible).toBe(true);
    const m = new Matrix4();
    mesh.getMatrixAt(0, m);
    expect(new Vector3().setFromMatrixPosition(m).distanceTo(p)).toBeLessThan(1e-5);
    return new Matrix4().extractRotation(m);
  }
  expect(matrixAt(0).equals(matrixAt(1 / 24))).toBe(false);
});

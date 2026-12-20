/* Renderer, scene assembly and the frame loop. Reads state every frame; writes
   only sim time and the selected body's live distance. */
import { AmbientLight, PerspectiveCamera, Raycaster, Scene, Vector2, Vector3 } from 'three';
import { SUN } from '../data/bodies';
import { centuries } from '../physics/time';
import { createBelt } from './belt';
import { createFreeRig, type RigBody } from '../shared/camera';
import { createDrift } from './drift';
import { createLabels } from './labels';
import { createOrbits } from './orbits';
import { createPlanets, type Planet } from './planets';
import { createShadowCones, type ShadowBody } from './shadows';
import { systemSpan } from './bodies/moons';
import { saturnDetail } from './bodies/saturn-detail';
import { eclipticToScene, isTrueScale } from './scale';
import { createStage } from '../shared/renderer';
import { createSky } from '../shared/sky/sky';
import { orreryUnits } from './rig-units';
import { createSkyDetail } from './sky/detail';
import { ENCKE } from './sky/encke';
import { createConstellations } from './sky/constellations';
import { PAUSED_IDX, SPEEDS, actions, camera as cameraState, focusView, selected, selectedDistance, sim, toggles, type Toggles } from './state';
import type { Director } from './director';
import { createLightMeter } from './real-light';
import { createSun } from './sun';
import { createTrails } from './trails';
import { createTourCamera } from './tour/camera';
import { advanceTour } from './tour/playback';

/** What a fly-to fits on screen, beyond the planet itself. */
const FRAME_EXTENT: Record<string, (p: Planet) => number> = {
  Saturn: p => p.mesh.scale.x * (p.rings ? p.rings.sys.outer / p.eqKm : 1) * 1.05,
  Jupiter: () => systemSpan('Jupiter', isTrueScale()) * 0.8,
};

// dimmed body colours: trails add up where helixes cross, so they start below full brightness
const TRAIL_COLORS: Record<string, number> = {
  Mercury: 0x8a8580, Venus: 0xc8b27a, Earth: 0x4f8fe0, Mars: 0xc0603a, Jupiter: 0xc49a6c,
  Saturn: 0xc8b47c, Uranus: 0x7cc8cc, Neptune: 0x4f6fd8, Pluto: 0xa08c78,
};

export function startOrrery(canvas: HTMLCanvasElement): void {
  const scene = new Scene();
  const camera = new PerspectiveCamera(50, 1, 1e-5, 1e7);
  camera.position.set(0, 130, 210);
  // log depth: one buffer spans a close-up of Phobos and the whole true-scale system
  const stage = createStage(canvas, camera);
  const { renderer, perf } = stage;

  // faint neutral fill: night sides read as near-black, not blue-grey
  const fill = new AmbientLight(0xffffff, 0.035 * Math.PI);
  scene.add(fill);
  const meter = createLightMeter();
  const sky = createSky(scene, { glare: meter.glare });
  const constellations = createConstellations(scene);
  const sun = createSun(scene, meter.exposure);
  const planets = createPlanets(scene, meter.exposure);
  const receivers = [
    ...planets.list.map(p => ({ position: p.group.position, radius: () => p.mesh.scale.x, light: p.light })),
    ...planets.moonBodies.map(m => ({ position: m.world, radius: () => m.mesh.scale.x, light: m.light })),
  ];
  const saturn = planets.byName.Saturn;
  const updateRings = saturnDetail(saturn.rings!, saturn.tiltG.quaternion);
  const orbits = createOrbits(scene);
  const belt = createBelt(scene, meter.exposure);
  const trails = createTrails(scene, () => renderer.getPixelRatio());
  const drift = createDrift();
  const shadows = createShadowCones(scene);
  const shadowBodies: ShadowBody[] = [
    ...planets.list.map(p => ({
      position: p.group.position,
      get radius() { return p.mesh.scale.x; },
      get reach() { return 1.15 * (p.moonSystem.spheres.length ? systemSpan(p.name, true) : 60 * p.mesh.scale.x); },
    })),
    ...planets.moonBodies.map(m => ({
      position: m.world,
      get radius() { return m.mesh.scale.x; },
      get reach() { return 1.15 * m.mesh.position.length(); },
    })),
  ];

  const rigBodies: RigBody[] = [
    { name: 'Sun', position: sun.mesh.position, radius: () => sun.mesh.scale.x, radiusKm: SUN.radiusKm },
    ...planets.list.map((p): RigBody => ({
      name: p.name, position: p.group.position, radius: () => p.mesh.scale.x, radiusKm: p.radiusKm,
      frameRadius: () => FRAME_EXTENT[p.name]?.(p) ?? p.mesh.scale.x,
      pole: out => out.set(0, 1, 0).applyQuaternion(p.tiltG.quaternion),
      phaseDeg: p.name === 'Earth' ? 60 : 38,
    })),
    ...planets.moonBodies.map(m => ({ name: m.name, position: m.world, radius: () => m.mesh.scale.x, radiusKm: m.radiusKm })),
  ];
  const detail = createSkyDetail(scene, rigBodies, drift.offset, meter.exposure);
  const bodyByName = Object.fromEntries(rigBodies.map(b => [b.name, b]));
  bodyByName[ENCKE.name] = detail.comet.body;
  const tourCamera = createTourCamera(bodyByName);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const ray = new Raycaster(), ndc = new Vector2();
  const pick = (x: number, y: number): string | null => {
    ray.setFromCamera(ndc.set(x, y), camera);
    const meshes = [sun.mesh, ...planets.meshes];
    if (detail.label.enabled()) meshes.push(detail.comet.nucleus);
    const hit = ray.intersectObjects(meshes)[0];
    return hit ? hit.object.userData.body as string : null;
  };
  const moonByName = Object.fromEntries(planets.moonBodies.map(m => [m.name, m]));
  const moonDistKm = (name: string) => moonByName[name].distKm;
  const rig = createFreeRig(camera, renderer.domElement, {
    bodies: rigBodies,
    state: cameraState,
    select: actions.select,
    units: orreryUnits(rigBodies[0]),
    onClick: (x, y) => { const name = pick(x, y); if (name) actions.focus(name); },
    onDoubleClick: (x, y) => { if (!pick(x, y)) actions.release(); },
  });

  const labels = createLabels(
    [detail.label, { name: 'Sun', position: sun.mesh.position, radiusKm: SUN.radiusKm, radius: () => sun.mesh.scale.x },
      ...planets.list.map(p => ({ name: p.name, dwarf: p.name === 'Pluto', position: p.group.position, radiusKm: p.radiusKm, radius: () => p.mesh.scale.x })),
      ...planets.moonBodies.map(m => ({ name: m.name, parent: m.parent, position: m.world, radiusKm: m.radiusKm, radius: () => m.mesh.scale.x }))],
    name => actions.focus(name),
  );

  selected.subscribe(body => {
    if (!body) { rig.release(); return; }
    const view = focusView.get();
    focusView.set(null);
    // An event can jump to a new epoch and focus before the next frame.
    if (body === ENCKE) detail.update(sim.get().time);
    rig.focus(bodyByName[body.name], view ? eclipticToScene(view) : undefined);
  });

  let prevToggles: Toggles | null = null;
  toggles.subscribe(t => {
    fill.visible = !t.realLight;
    orbits.group.visible = t.orbits;
    belt.setVisible(t.belts);
    constellations.setVisible(t.constellations);
    labels.setVisible(t.labels);
    if (prevToggles && t.trueScale !== prevToggles.trueScale) {
      orbits.rebuild(centuries(sim.get().time));
      trails.clear();
      rig.refocus();
    }
    if (prevToggles?.drift && !t.drift) {
      rig.translate(drift.offset.clone().negate());
      drift.reset();
      trails.clear();
    }
    prevToggles = t;
  });

  const noDelta = new Vector3();
  let last = performance.now();
  let lastSimTime = sim.get().time;
  const params = new URLSearchParams(location.search);
  const scripted = import.meta.env.DEV && params.has('demo');
  const capture = scripted && params.has('capture');
  let director: Director | null = null;
  let touring = false;

  /** `draw` false advances everything but skips drawing: a capture chunk catching up to its start. */
  function frame(now: number, draw = true) {
    if (!capture) requestAnimationFrame(frame);
    perf.begin(now);
    const elapsed = (now - last) / 1000;
    const dt = Math.min(0.1, elapsed);
    last = now;
    director?.tick(dt);
    const shot = advanceTour(dt);
    if (touring !== !!shot) {
      touring = !!shot;
      trails.setBrightness(touring ? 0 : 1);
    }

    const s = sim.get();
    // a date jump (picker, Now): trails would streak across it, orbits were built for another epoch
    if (Math.abs(s.time - lastSimTime) > 86400000) {
      trails.clear();
      orbits.rebuild(centuries(s.time));
    }
    const speed = shot ? 0 : director?.rate() ?? SPEEDS[s.speedIdx].mult;
    const time = s.time + dt * speed * 1000;
    if (!shot) sim.set({ ...s, time });
    lastSimTime = time;
    const dtDays = dt * speed / 86400;
    const T = centuries(time);
    const t = toggles.get();

    const sunDelta = t.drift && speed > 0 ? drift.advance(dtDays) : noDelta;
    const shift = t.drift ? drift.rebaseShift() : null;
    if (shift) {
      rig.translate(shift.clone().negate());
      trails.shift(shift);
    }
    sun.update(drift.offset, dt, speed, (time - Date.UTC(2000, 0, 1, 12)) / 86400000);
    orbits.group.position.copy(drift.offset);
    planets.update({ T, time, dt, dtDays, speed, sunPos: drift.offset });
    belt.update(time, drift.offset);
    detail.update(time);
    shadows.update(t.shadows && t.trueScale, drift.offset, shadowBodies);

    if (t.drift && !shot) {
      trails.push('Sun', 0xffc46b, 3, drift.offset);
      planets.list.forEach(p => trails.push(p.name, TRAIL_COLORS[p.name] ?? 0x8090c0, 1.6, p.group.position));
    }

    if (!shot) rig.update(dt, sunDelta);
    director?.afterUpdate();
    const view = shot ? tourCamera(camera, shot, reducedMotion.matches) : camera;
    sun.setGlare(meter.update(t.realLight, elapsed, view, sun.mesh.position, sun.mesh.scale.x, receivers));

    const body = selected.get();
    if (body) selectedDistance.set(body.isSun ? '0 AU, by definition'
      : body === ENCKE ? detail.comet.au.toFixed(3) + ' AU'
      : body.parent ? Math.round(moonDistKm(body.name)).toLocaleString('en-US') + ' km'
      : planets.byName[body.name].au.toFixed(3) + ' AU');

    if (draw) {
      planets.updateView(view, time, touring);
      updateRings(view, time, speed, dt);
      sky.update(view);
      detail.draw(view, dt, speed);
      belt.draw(view, canvas.clientHeight || innerHeight);
      constellations.update(view);
      labels.update(view, now);
      stage.render(scene, view);
    }
    perf.end();
  }

  orbits.rebuild(centuries(sim.get().time));
  if (reducedMotion.matches) actions.setSpeed(PAUSED_IDX);
  if (scripted) {
    void import('./director')
      .then(m => m.startDirector({ rig, camera, bodies: rigBodies, trails, step: (dt, draw) => frame(last + dt * 1000, draw) }))
      .then(d => { director = d; });
  }
  if (!capture) requestAnimationFrame(frame);
}

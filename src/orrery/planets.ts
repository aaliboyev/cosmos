/* Planets: real surface maps, IAU pole orientation and prime meridian for the
   sim date, oblate giants, rings, atmospheres, and each planet's moon system. */
import {
  CanvasTexture, Color, Group, Matrix4, Mesh, MeshLambertMaterial, MeshPhongMaterial, MeshStandardMaterial, PointLight,
  SRGBColorSpace, SphereGeometry, Sprite, SpriteMaterial, TextureLoader, Vector2, Vector3, type PerspectiveCamera,
  type Scene, type Texture,
} from 'three';
import { BODIES, type PlanetInfo } from '../data/bodies';
import { SATURN_RINGS, URANUS_RINGS, type RingSystem } from '../data/rings';
import { AU_KM, bodyPosAU } from '../physics/ephemeris';
import { orientation } from '../physics/rotation';
import { createMoonSystem, type MoonBody, type MoonSystem } from './bodies/moons';
import { setupLivingEarth } from './bodies/earth/living-earth';
import { createGiantWeather } from './bodies/giant-weather';
import { basisToScene } from './bodies/orient';
import { createRings, ringProfileTexture, type RingUniforms, type Rings } from './bodies/rings';
import { eclipseUniforms, type EclipseUniforms } from './bodies/eclipse';
import { atmosphereMaterial, patchSurface } from './bodies/surface';
import { SUN_GAIN, bodyLight, reflectedFraction, updateSunlight, type BodyLight, type Exposure } from './real-light';
import { distScene, eclipticToScene, isTrueScale, trueRadius } from './scale';
import { selected, toggles } from './state';
import { markerTex } from './textures';
import mercuryUrl from '../assets/planets/mercury.webp';
import venusUrl from '../assets/planets/venus_atmosphere.webp';
import marsUrl from '../assets/planets/mars.webp';
import jupiterUrl from '../assets/planets/jupiter.webp';
import saturnUrl from '../assets/planets/saturn.webp';
import uranusUrl from '../assets/planets/uranus.webp';
import neptuneUrl from '../assets/planets/neptune.webp';
import plutoUrl from '../assets/planets/pluto.webp';
import earthColorUrl from '../assets/planets/earth_color_4096.webp';
import earthNightUrl from '../assets/planets/earth_nightmap.webp';
import earthNormalUrl from '../assets/planets/earth_normal_2048.webp';
import earthSpecularUrl from '../assets/planets/earth_specular_2048.webp';
import earthCloudsUrl from '../assets/planets/earth_clouds_1024.webp';

interface Look {
  url: string;
  bump?: number;
  /** brightness left at the limb (thick atmospheres) */
  limb?: number;
  /** day-side fresnel rim: color, strength, falloff power */
  rim?: [string, number, number];
  rings?: RingSystem;
  ringTint?: string;
  /** map brightness scale: these maps are display images, not albedo */
  gain?: number;
}

const LOOKS: Record<string, Look> = {
  Mercury: { url: mercuryUrl, bump: 2, gain: 0.9 },
  Venus: { url: venusUrl, gain: 0.6, limb: 0.7, rim: ['#f6dfae', 0.9, 2.2] },
  Earth: { url: earthColorUrl },
  Mars: { url: marsUrl, bump: 1.5, rim: ['#f0a57e', 0.35, 4] },
  Jupiter: { url: jupiterUrl, gain: 0.85, limb: 0.5, rim: ['#efe0c4', 0.22, 3] },
  Saturn: { url: saturnUrl, gain: 0.85, limb: 0.5, rim: ['#efe2bf', 0.2, 3], rings: SATURN_RINGS, ringTint: '#e9dcc0' },
  Uranus: { url: uranusUrl, gain: 0.5, limb: 0.6, rim: ['#c4f1ff', 0.35, 2.5], rings: URANUS_RINGS, ringTint: '#b8b0a6' },
  Neptune: { url: neptuneUrl, gain: 0.85, limb: 0.6, rim: ['#93b6ff', 0.4, 2.5] },
  Pluto: { url: plutoUrl, bump: 1.5, rim: ['#b9c9e8', 0.14, 4] },
};

const J2000_MS = Date.UTC(2000, 0, 1, 12);

export interface Planet extends PlanetInfo {
  group: Group;      // orbital position (translation only; moons live here too)
  tiltG: Group;      // body frame at W = 0: local +y is the IAU pole
  mesh: Mesh<SphereGeometry, MeshStandardMaterial | MeshPhongMaterial>;
  rings: Rings | null;
  moonSystem: MoonSystem;
  marker: Sprite;
  light: BodyLight;
  au: number;        // current heliocentric distance
  eqKm: number;      // equatorial radius
  weather?: ReturnType<typeof createGiantWeather>;
  clouds?: Mesh;
  moonLight?: PointLight;
  /** the Moon's shadow on Earth */
  eclipse?: EclipseUniforms;
}

export interface FrameContext {
  T: number;          // Julian centuries since J2000
  time: number;       // sim time, ms UTC
  dt: number;         // real seconds since last frame
  dtDays: number;     // sim days since last frame
  speed: number;      // sim seconds per real second
  sunPos: Vector3;    // scene position of the Sun
}

export interface Planets {
  list: Planet[];
  byName: Record<string, Planet>;
  meshes: Mesh[];
  moonBodies: MoonBody[];
  update(ctx: FrameContext): void;
  updateView(camera: PerspectiveCamera, time: number, touring: boolean): void;
}

const loader = new TextureLoader();
function colorMap(url: string): Texture {
  const t = loader.load(url);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function createPlanets(scene: Scene, exposure: Exposure): Planets {
  const sunWorld = new Vector3();
  const sunU = { value: sunWorld };
  const sphere = new SphereGeometry(1, 96, 48);

  const list: Planet[] = BODIES.map(b => {
    const look = LOOKS[b.name];
    const light = bodyLight(exposure);
    const group = new Group();
    const tiltG = new Group();
    const isEarth = b.name === 'Earth';
    const map = isEarth ? new CanvasTexture(document.createElement('canvas')) : colorMap(look.url);
    // Earth: tight, faint specular — under the strong Sun a broad lobe reads as grey fog on the oceans
    const mat = isEarth
      ? new MeshPhongMaterial({ map, shininess: 60, specular: new Color(0x2a3440).multiplyScalar(0.35) })
      : new MeshStandardMaterial({ map, color: new Color().setScalar(look.gain ?? 1), roughness: 1, metalness: 0, ...(look.bump ? { bumpMap: map, bumpScale: look.bump } : {}) });
    const mesh = new Mesh(sphere, mat);
    mesh.userData.body = b.name;
    tiltG.add(mesh); group.add(tiltG); scene.add(group);

    let rings: Rings | null = null;
    if (look.rings) {
      const uniforms: RingUniforms = {
        ...light,
        uProfile: { value: ringProfileTexture(look.rings) },
        uSun: sunU,
        uCenter: { value: group.position },
        uNormal: { value: new Vector3(0, 1, 0) },
        uInner: { value: 1 }, uOuter: { value: 2 }, uPlanetR: { value: 1 },
        uTint: { value: new Color(look.ringTint) },
        uGain: { value: 1.6 },
      };
      rings = createRings(look.rings, uniforms);
      tiltG.add(rings.mesh);
    }
    if (!isEarth) patchSurface(mat, { sun: sunU, light, limb: look.limb, rings: rings?.uniforms });
    const weather = createGiantWeather(b.name, mat);
    if (look.rim) {
      const shell = new Mesh(sphere, atmosphereMaterial(sunU, light, ...look.rim));
      shell.scale.setScalar(look.rings || look.limb ? 1.012 : 1.025);
      mesh.add(shell);
    }

    const marker = new Sprite(new SpriteMaterial({ map: markerTex(), depthWrite: false, transparent: true, sizeAttenuation: false }));
    marker.scale.setScalar(0.022);
    marker.visible = false;
    group.add(marker);

    const eqKm = b.radiusKm / Math.cbrt(1 - b.flattening);
    return { ...b, light, group, tiltG, mesh, rings, weather, moonSystem: createMoonSystem(b.name, group, sunU, exposure), marker, au: 0, eqKm };
  });
  const byName: Record<string, Planet> = Object.fromEntries(list.map(p => [p.name, p]));
  const updateEarth = setupEarth(scene, byName.Earth, sunU);

  const basis = new Matrix4(), normal = new Vector3(), parentAU = new Vector3();
  const moonBodies = list.flatMap(p => p.moonSystem.spheres);

  function update({ T, time, dt, speed, sunPos }: FrameContext) {
    const trueScale = isTrueScale();
    const d = (time - J2000_MS) / 86400000;
    const jd = d + 2451545.0;
    sunWorld.copy(sunPos);
    const sel = selected.get();
    const { orbits: orbitsOn, realLight } = toggles.get();

    for (const p of list) {
      const pos = bodyPosAU(p.name, T);
      p.au = Math.hypot(pos.x, pos.y, pos.z);
      eclipticToScene(pos, parentAU);
      updateSunlight(p.light, parentAU);
      p.group.position.copy(parentAU).normalize().multiplyScalar(distScene(p.au)).add(sunPos);

      const eq = (trueScale ? trueRadius(p.radiusKm) : p.visR) / Math.cbrt(1 - p.flattening);
      p.mesh.scale.set(eq, eq * (1 - p.flattening), eq);

      const o = orientation(p.name, d);
      p.tiltG.quaternion.setFromRotationMatrix(basisToScene(o, basis));
      p.mesh.rotation.y = o.W;
      if (p.clouds && speed !== 0) p.clouds.rotation.y += dt * 0.004 * Math.sign(speed);

      if (p.rings) {
        p.rings.mesh.scale.setScalar(eq * p.rings.sys.planetRadiusKm / p.eqKm);
        const u = p.rings.uniforms;
        u.uNormal.value.copy(normal.set(0, 1, 0).applyQuaternion(p.tiltG.quaternion));
        u.uInner.value = p.rings.sys.inner / p.eqKm * eq;
        u.uOuter.value = p.rings.sys.outer / p.eqKm * eq;
        u.uPlanetR.value = eq;
      }

      const showMoonOrbits = orbitsOn && !!sel && (sel.name === p.name || sel.parent === p.name);
      p.moonSystem.update(jd, T, p.group.position, parentAU, p.eqKm, eq, trueScale, showMoonOrbits);

      for (const moon of p.moonSystem.spheres) {
        if (!realLight && moon.name !== 'Moon') continue;
        updateMoonLight(p, moon, realLight);
      }
    }
    updateEarth(d);
  }

  // Measure projected sizes after the manual, scripted or tour camera has moved.
  function updateView(camera: PerspectiveCamera, time: number, touring: boolean) {
    const { trueScale, realLight } = toggles.get();
    const pxPerUnit = innerHeight / 2 / Math.tan((camera.fov * Math.PI) / 360);
    const d = (time - J2000_MS) / 86400000;
    for (const p of list) {
      // true-scale marker: a dot while the planet is sub-pixel, gone once it resolves
      const px = p.mesh.scale.x / Math.max(camera.position.distanceTo(p.group.position), 1e-9) * pxPerUnit;
      p.weather?.(d, px);
      const fade = Math.min(1, Math.max(0, (4 - px) / 2.5));
      p.marker.visible = !touring && trueScale && fade > 0;
      // Unresolved disks are navigation aids. Compress the flux range to keep
      // outer targets findable while distinguishing them from the inner worlds.
      p.marker.material.opacity = realLight ? fade * Math.min(1, p.light.uSolar.value ** 0.2) : fade;
    }
  }

  function updateMoonLight(p: Planet, moon: MoonBody, realLight: boolean) {
    updateSunlight(moon.light, parentAU, moon.offsetKm);
    const toParent = moon.light.uBounceDir.value.copy(moon.offsetKm).normalize().negate();
    const cosPhase = -toParent.dot(p.light.uToSun.value);
    const reflected = p.light.uSolar.value * reflectedFraction(p.name, p.radiusKm, moon.distKm, cosPhase);
    // Approximate disk colour at full phase.
    const tint = moon.light.uBounce.value;
    if (p.name === 'Earth') tint.set(0.60, 0.78, 1);
    else tint.set(1, 0.94, 0.84);
    tint.multiplyScalar(SUN_GAIN * reflected);

    // True shadow geometry in 1000 km, independent of the layout.
    const onMoon = moon.eclipse;
    onMoon.uEclCenter.value.copy(moon.world);
    onMoon.uEclR.value = moon.mesh.scale.x;
    onMoon.uEclRecv.value.copy(moon.offsetKm).multiplyScalar(1 / 1000);
    onMoon.uEclRecvR.value = moon.radiusKm / 1000;
    onMoon.uEclSun.value.copy(parentAU).multiplyScalar(-AU_KM / 1000);

    if (!p.moonLight || !p.eclipse) return;
    // Replace the original exaggerated point light with a local contribution on Earth alone.
    p.moonLight.position.copy(moon.world);
    p.moonLight.intensity = realLight ? 0 : 0.35 * Math.PI * (1 - cosPhase) / 2;
    p.light.uBounceDir.value.copy(toParent).negate();
    const moonshine = moon.light.uSolar.value * reflectedFraction('Moon', moon.radiusKm, moon.distKm, toParent.dot(moon.light.uToSun.value));
    p.light.uBounce.value.set(0.86, 0.92, 1).multiplyScalar(SUN_GAIN * moonshine);

    const onEarth = p.eclipse;
    onEarth.uEclCenter.value.copy(p.group.position);
    onEarth.uEclR.value = p.mesh.scale.x;
    onEarth.uEclRecv.value.copy(moon.offsetKm).multiplyScalar(-1 / 1000);
    onEarth.uEclRecvR.value = p.eqKm / 1000;
    onEarth.uEclSun.value.copy(onMoon.uEclSun.value).addScaledVector(moon.offsetKm, -1 / 1000);
  }

  return { list, byName, meshes: [...list.map(p => p.mesh), ...moonBodies.map(m => m.mesh)], moonBodies, update, updateView };
}

// NASA Blue Marble color (Tashkent marked) + relief + ocean shine + clouds + city lights
function setupEarth(scene: Scene, e: Planet, sun: { value: Vector3 }) {
  const mat = e.mesh.material as MeshPhongMaterial;
  const night = colorMap(earthNightUrl);
  e.eclipse = eclipseUniforms(1737.4, new Color(0, 0, 0), 1, 0.75);
  patchSurface(mat, { sun, light: e.light, night: { map: night, gain: 1.6 }, eclipse: e.eclipse });

  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d')!; g.drawImage(img, 0, 0);
    // Tashkent: 41.31 N, 69.24 E
    const tx = (69.24 + 180) / 360 * c.width, ty = (90 - 41.31) / 180 * c.height, s = c.width / 2048;
    g.strokeStyle = '#ffffff'; g.lineWidth = 2.5 * s;
    g.beginPath(); g.arc(tx, ty, 7 * s, 0, 7); g.stroke();
    g.fillStyle = '#ff3b30'; g.beginPath(); g.arc(tx, ty, 3.5 * s, 0, 7); g.fill();
    const tex = new CanvasTexture(c);
    tex.anisotropy = 8;
    tex.colorSpace = SRGBColorSpace;
    mat.map?.dispose();
    mat.map = tex;
  };
  img.src = earthColorUrl;

  mat.normalMap = loader.load(earthNormalUrl);
  mat.normalScale = new Vector2(0.85, 0.85);
  mat.specularMap = loader.load(earthSpecularUrl);

  e.moonLight = new PointLight(0xbfd4ff, 0, 60, 0);
  scene.add(e.moonLight);

  const clouds = new Mesh(new SphereGeometry(1.008, 96, 48),
    new MeshLambertMaterial({ map: colorMap(earthCloudsUrl), transparent: true, opacity: 0.55, depthWrite: false }));
  patchSurface(clouds.material, { sun, light: e.light, eclipse: e.eclipse });
  e.mesh.add(clouds);
  e.clouds = clouds;
  const shell = new Mesh(e.mesh.geometry, atmosphereMaterial(sun, e.light, '#6aa6ff', 1.1, 3.2, e.eclipse));
  shell.scale.setScalar(1.03);
  e.mesh.add(shell);
  return setupLivingEarth(e.mesh, clouds, shell, sun, e.eclipse, e.light);
}

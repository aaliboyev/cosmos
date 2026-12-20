/* Radiometry lives in AU and km. Only the camera (metering, glare and
   occultation of the displayed Sun) needs the orrery's scene coordinates. */
import { MathUtils, Vector3, Vector4, type PerspectiveCamera } from 'three';
import { AU_KM } from '../physics/ephemeris';

// Match the original Sun at 1 AU. Three's Lambert BRDF divides the incident light by π.
export const SUN_GAIN = 2.4;
export const solarIrradiance = (au: number): number => 1 / (au * au);

// Approximate visual geometric albedos of the bodies that illuminate satellites.
const ALBEDO: Record<string, number> = {
  Earth: 0.43, Moon: 0.12, Mars: 0.17, Jupiter: 0.54, Saturn: 0.47, Uranus: 0.49, Neptune: 0.44, Pluto: 0.62,
};

/** Lambert sphere phase law times the solid angle of the reflector, relative to local sunlight. */
export function reflectedFraction(name: string, radiusKm: number, distanceKm: number, cosPhase: number): number {
  const phase = Math.acos(MathUtils.clamp(cosPhase, -1, 1));
  const lit = (Math.sin(phase) + (Math.PI - phase) * Math.cos(phase)) / Math.PI;
  return (ALBEDO[name] ?? 0) * (radiusKm / distanceKm) ** 2 * lit;
}

export type Exposure = { value: number };  // shared camera gain, zero selects the original rendering
export function bodyLight(exposure: Exposure) {
  return {
    uExposure: exposure,
    uSolar: { value: 1 },
    uToSun: { value: new Vector3() },
    uBounceDir: { value: new Vector3() },
    uBounce: { value: new Vector3() },
  };
}
export type BodyLight = ReturnType<typeof bodyLight>;

/** Heliocentric parent vector in AU and satellite offset in km, both in scene axes. */
export function updateSunlight(light: BodyLight, parentAU: Vector3, offsetKm?: Vector3) {
  const dir = light.uToSun.value.copy(parentAU);
  if (offsetKm) dir.addScaledVector(offsetKm, 1 / AU_KM);
  const au = dir.length();
  light.uSolar.value = solarIrradiance(au);
  dir.multiplyScalar(-1 / au);
}

/** Fraction of the solar disk left in view, using angular radii and separation. */
export function visibleSun(sun: number, body: number, separation: number): number {
  if (separation >= sun + body) return 1;
  if (separation <= Math.abs(sun - body)) return Math.max(0, 1 - (body / sun) ** 2);
  const x = (sun * sun - body * body + separation * separation) / (2 * separation);
  const segment = (r: number, d: number) => r * r * Math.acos(MathUtils.clamp(d / r, -1, 1))
    - d * Math.sqrt(Math.max(0, r * r - d * d));
  const area = segment(sun, x) + segment(body, separation - x);
  return MathUtils.clamp(1 - area / (Math.PI * sun * sun), 0, 1);
}

interface Receiver {
  position: Vector3;
  radius: () => number;
  light: BodyLight;
}

export function createLightMeter() {
  const exposure = { value: 0 };
  const glare: [Vector4, Vector4] = [new Vector4(), new Vector4()]; // direction and strength of Sun and brightest resolved world
  const view = new Vector3(), toSun = new Vector3(), toBody = new Vector3();
  let stops = 0;

  function update(enabled: boolean, dt: number, camera: PerspectiveCamera, sun: Vector3, radius: number, bodies: Receiver[]) {
    const [solar, planet] = glare;
    solar.set(0, 0, 0, 0);
    planet.set(0, 0, 0, 0);
    if (!enabled) {
      stops = exposure.value = 0;
      return 1;
    }

    camera.getWorldDirection(view);
    const distance = toSun.subVectors(sun, camera.position).length();
    toSun.normalize();
    const sunAngle = Math.asin(Math.min(1, radius / distance));
    let visibility = 1;
    let sum = 0, weight = 0;
    for (const body of bodies) {
      const d = toBody.subVectors(body.position, camera.position).length();
      toBody.normalize();
      const angle = Math.asin(Math.min(1, body.radius() / d));
      if (d < distance && toBody.dot(toSun) > 0) {
        visibility = Math.min(visibility, visibleSun(sunAngle, angle, toBody.angleTo(toSun)));
      }
      // A narrow central spot also meters small targets like Jupiter framed with its moons.
      const offAxis = Math.max(0, view.angleTo(toBody) - angle);
      const w = MathUtils.smoothstep(angle, 0.002, 0.018) / (1 + (offAxis / 0.10) ** 4);
      const flux = body.light.uSolar.value;
      sum += w * Math.log2(flux);
      weight += w;
      const phase = (1 - toBody.dot(body.light.uToSun.value)) / 2;
      const brightness = Math.min(1, angle * 5) * phase * Math.min(1, Math.sqrt(flux * exposure.value));
      if (brightness > planet.w) planet.set(toBody.x, toBody.y, toBody.z, brightness);
    }
    // The halo keeps a small pixel floor. Let its intensity fade as the real disk shrinks.
    const halo = 1.5 * Math.min(1, Math.sqrt(sunAngle / 0.001));
    solar.set(toSun.x, toSun.y, toSun.z, visibility * Math.min(1, halo));
    const inView = 1 - MathUtils.smoothstep(view.angleTo(toSun) - sunAngle, 0, camera.fov * Math.PI / 360);
    // Recover only 62% of the difference in stops. Never normalize all planets to the same white.
    const target = MathUtils.clamp(-0.62 * sum / Math.max(1, weight), -2, 6.5);
    const goal = MathUtils.lerp(target, -1.2, inView * solar.w);
    stops += (goal - stops) * (1 - Math.exp(-Math.max(0, dt) / (goal < stops ? 0.25 : 0.55)));
    exposure.value = 2 ** stops;
    return visibility * halo;
  }
  return { exposure, glare, update };
}

// Work in linear HDR up to the output of each material. A soft toe makes weak
// reflected light legible without adding a black floor. Roll off by peak to preserve hue.
export const CAMERA_GLSL = /* glsl */`
  uniform float uExposure;
  vec3 expose(vec3 light) {
    vec3 c = max(light * uExposure, vec3(0.0));
    float peak = max(max(c.r, c.g), c.b);
    float lifted = peak + 0.10 * sqrt(peak);
    return c * (lifted / ((1.0 + lifted) * max(peak, 1e-12)));
  }
`;

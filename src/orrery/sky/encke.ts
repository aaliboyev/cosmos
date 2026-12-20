import { Vector3 } from 'three';
import type { BodyInfo } from '../../data/bodies';
import type { SkyEvent } from '../../data/events';
import { keplerPos } from '../../physics/ephemeris';
import { DEG, julianDate } from '../../physics/time';

// JPL SBDB 2P, K273/39, epoch JD 2460742.5 TDB. Fixed osculating ellipse.
// https://ssd-api.jpl.nasa.gov/sbdb.api?sstr=2P&full-prec=true&phys-par=true
export const ENCKE: BodyInfo = {
  name: '2P/Encke', kind: 'Periodic comet', radiusKm: 2.4, visR: 0.14,
  year: '3.30 years', day: '≈11 hours',
  note: 'A little visitor from inside Jupiter’s orbit. Watch the ice wake up as it comes in toward the Sun.',
};
export const PERIHELION = 2460240.064597;
export const PERIOD = 1206.713237;
const node = 334.013515;
const ellipse = {
  a: 2.218215658, ecc: 0.847081416, i: 11.342780 * DEG,
  O: node, w: node + 187.280582, L: 0,
};

export const ENCKE_EVENT: SkyEvent = {
  id: 'encke-2023', title: 'Encke at perihelion', kind: 'Comet',
  time: '2023-10-22T13:32:00Z', focus: ENCKE.name, spanHours: 720,
  facts: [['Distance to Sun', '0.339 AU'], ['Orbit tilt', '11.3°']],
  text: [
    'The solar wind sweeps ions straight away from the Sun. Heavier dust keeps moving along the orbit, bending the pale tail into a fan.',
    'Both tails are exaggerated to show their shapes.',
  ],
  tip: 'Try one day per second and watch the blue tail swing around the Sun.',
};

/** AU in scene axes, before distance compression. UTC stands in for TDB. */
export function enckeAt(jd: number, out = new Vector3()): Vector3 {
  const p = keplerPos(ellipse, (jd - PERIHELION) * 360 / PERIOD);
  return out.set(p.x, p.z, -p.y);
}

export const orbitNormal = enckeAt(PERIHELION).cross(enckeAt(PERIHELION + 1)).normalize();

/** Dust retains angular momentum. Curve it toward the trailing orbital tangent.
 * The ion tail follows the Sun-nucleus ray irrespective of orbital velocity. */
export function cometFrame(time: number, radial: Vector3, trailing: Vector3) {
  const au = enckeAt(julianDate(time), radial).length();
  radial.normalize();
  trailing.crossVectors(radial, orbitNormal).normalize();
  const activity = 1 / (1 + (au / 1.35) ** 4);
  return { au, activity };
}

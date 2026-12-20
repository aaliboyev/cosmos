import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import type { RigBody } from '../../shared/camera';
import { lookQuaternion } from '../../shared/camera/math';
import { SHOT_SECONDS, STOPS, type Shot } from './playback';

/** A separate lens keeps the manual rig (including free flight, pan and a
    partially completed fly-to) exactly where the viewer left it. */
export function createTourCamera(bodies: Record<string, RigBody>) {
  const lens = new PerspectiveCamera();
  const pole = new Vector3(), light = new Vector3(), direction = new Vector3();
  const rad = MathUtils.DEG2RAD;

  return (camera: PerspectiveCamera, shot: Shot, reduced: boolean) => {
    lens.copy(camera, false);
    const { name, phase, sweep, dolly } = STOPS[shot.index];
    const body = bodies[name];
    const center = body.position;
    const t = reduced ? 0.5 : shot.elapsed / SHOT_SECONDS;
    const arc = -Math.cos(Math.PI * t);
    const approach = dolly === 'pass' ? 1 - arc * arc : (1 + (dolly === 'in' ? arc : -arc)) / 2;
    const rings = name === 'Saturn';

    // Sweep across the sunlit hemisphere. Lift toward the light-facing pole
    // for a clear view of the rings, even near Saturn's equinox.
    pole.set(0, 1, 0);
    body.pole?.(pole);
    light.subVectors(bodies.Sun.position, center).normalize();
    const north = light.dot(pole);
    direction.copy(light).addScaledVector(pole, -north);
    if (direction.lengthSq() < 1e-8) direction.set(0, 0, 1).projectOnPlane(pole);
    const azimuth = (phase + sweep * arc / 2) * rad;
    const lift = rings ? 25 : name === 'Sun' ? 30 : 17;
    const elevation = (north < 0 ? -1 : 1) * (lift + 7 * arc + 22 * Math.abs(north)) * rad;
    direction.normalize().applyAxisAngle(pole, azimuth).multiplyScalar(Math.cos(elevation)).addScaledVector(pole, Math.sin(elevation));

    // Size the disk by its angular radius. Saturn's wide rings can use the
    // extra horizontal space in landscape; Jupiter's moons needn't all fit.
    const tanV = Math.tan(lens.fov * rad / 2);
    const extent = rings ? body.frameRadius!() : body.radius();
    const half = tanV * Math.min(lens.aspect, rings ? 1.55 : 1);
    const fill = (rings ? 0.60 : 0.44) + (rings ? 0.22 : 0.32) * approach;
    const distance = extent / Math.sin(Math.atan(half * fill));
    lens.position.copy(center).addScaledVector(direction, distance);
    lookQuaternion(lens.position, center, pole, lens.quaternion);
    // Lead the subject slightly on entry and let it drift through centre.
    lens.rotateY(Math.sign(sweep) * arc * Math.min(1, lens.aspect) * 0.085);
    if (rings) lens.rotateZ(-12 * rad);
    return lens;
  };
}

import {
  AdditiveBlending, DoubleSide, Mesh, PlaneGeometry, ShaderMaterial, Vector3, type Group, type PerspectiveCamera,
} from 'three';
import { DEG, normDeg } from '../../physics/time';
import { EQ_TO_SCENE, apply, unit } from '../../shared/sky/frames';

// IMO Meteor Shower Calendar, major annual showers, rounded J2000 radiants
// and peak solar longitudes. Widths are illustrative, in degrees.
export const SHOWERS = [
  { name: 'Quadrantids', peak: 283.15, ra: 230, dec: 49, width: 1.5 },
  { name: 'Lyrids', peak: 32.32, ra: 271, dec: 34, width: 2.5 },
  { name: 'Eta Aquariids', peak: 45.5, ra: 338, dec: -1, width: 5 },
  { name: 'Perseids', peak: 140, ra: 48, dec: 58, width: 4 },
  { name: 'Orionids', peak: 208, ra: 95, dec: 16, width: 4 },
  { name: 'Leonids', peak: 235.27, ra: 152, dec: 22, width: 2 },
  { name: 'Geminids', peak: 262.2, ra: 112, dec: 33, width: 3 },
];

export function activeShower(longitude: number) {
  for (const shower of SHOWERS) {
    const d = normDeg(longitude - shower.peak + 180) - 180;
    if (Math.abs(d) < 2 * shower.width) return { shower, gain: Math.exp(-((d / shower.width) ** 2)) };
  }
  return null;
}

/** Tangent chord in Earth radii, from ~130 km down to ~80 km. */
export function meteorPath(radiant: Vector3, angle: number, start: Vector3, end: Vector3) {
  end.set(0, 1, 0).cross(radiant).normalize().applyAxisAngle(radiant, angle).multiplyScalar(1.012);
  start.copy(end).addScaledVector(radiant, 0.13);
}

export function createMeteors(parent: Group) {
  const start = new Vector3(), end = new Vector3(), radiant = new Vector3();
  const uniforms = { start: { value: start }, end: { value: end }, age: { value: 0 }, gain: { value: 0 } };
  const streak = new Mesh(new PlaneGeometry(), new ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      uniform vec3 start, end;
      varying vec2 v;
      void main() {
        v = vec2(uv.x, 2.0 * uv.y - 1.0);
        vec3 p = (modelViewMatrix * vec4(mix(start, end, uv.x), 1.0)).xyz;
        vec3 side = cross(normalize(p), mat3(modelViewMatrix) * (start - end));
        p += normalize(side + 1e-12) * v.y * 0.014 * length(modelViewMatrix[0].xyz);
        gl_Position = projectionMatrix * vec4(p, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float age, gain;
      varying vec2 v;
      void main() {
        #include <logdepthbuf_fragment>
        float d = age - v.x;
        float a = exp(-7.0 * v.y * v.y) * exp(-max(0.0, d) * 4.0) * smoothstep(-0.055, 0.0, d);
        a *= smoothstep(0.0, 0.22, age) * (1.0 - smoothstep(0.8, 1.15, age));
        gl_FragColor = vec4(vec3(0.68, 0.86, 1.0), 1.85 * gain * a);
      }`,
  }));
  streak.material.forceSinglePass = true;
  streak.frustumCulled = false;
  parent.add(streak);
  let clock = 0;
  return (camera: PerspectiveCamera, earth: Vector3, radius: number, sun: Vector3, dt: number, speed: number) => {
    streak.visible = false;
    const distance = camera.position.distanceTo(earth) / radius;
    if (distance > 12) return;
    const active = activeShower(Math.atan2(earth.z - sun.z, sun.x - earth.x) / DEG);
    if (!active) return;
    // Keep rare flashes legible at fast time rates. Pause freezes them too.
    clock += dt * Math.sign(speed);
    const step = Math.floor(clock / 1.7);
    const age = (clock - step * 1.7) / 0.75;
    if (age > 1.15) return;
    radiant.fromArray(apply(EQ_TO_SCENE, unit(active.shower.ra, active.shower.dec)));
    meteorPath(radiant, step * 2.39996, start, end);
    uniforms.age.value = age;
    uniforms.gain.value = active.gain * Math.min(1, (12 - distance) / 5);
    streak.position.copy(earth);
    streak.scale.setScalar(radius);
    streak.visible = true;
  };
}

import {
  AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, Matrix3, Mesh, PlaneGeometry, ShaderMaterial,
  Vector2, Vector3, type Group, type PerspectiveCamera,
} from 'three';
import { DEG } from '../../physics/time';
import { EQ_TO_SCENE, apply, unit } from '../../shared/sky/frames';
import { AU_SCENE } from '../scale';

// J2000 centers in degrees (OpenNGC, SIMBAD for the Magellanic Clouds). Approximate apparent spans, axis ratios and
// position angles east of north. The wings are stretched for wide-field views.
export const OBJECTS = [
  { name: 'M31', ra: 10.685, dec: 41.269, span: 3.2, ratio: 0.32, pa: 38, galaxy: true },
  { name: 'M33', ra: 23.462, dec: 30.660, span: 1.2, ratio: 0.62, pa: 23, galaxy: true },
  { name: 'LMC', ra: 80.894, dec: -69.756, span: 10, ratio: 0.82, pa: 115, galaxy: false },
  { name: 'SMC', ra: 13.187, dec: -72.829, span: 5, ratio: 0.66, pa: 48, galaxy: false },
  { name: 'M42', ra: 83.819, dec: -5.390, span: 1.1, ratio: 0.87, pa: 60, galaxy: false },
  { name: 'M8', ra: 270.922, dec: -24.38, span: 1.5, ratio: 0.55, pa: 90, galaxy: false },
  { name: 'NGC 3372', ra: 161.286, dec: -59.867, span: 2, ratio: 0.85, pa: 30, galaxy: false },
  { name: 'NGC 7000', ra: 314.821, dec: 44.529, span: 2, ratio: 0.79, pa: 17, galaxy: false },
];

function catalogHaze() {
  const positions: number[] = [], coords: number[] = [];
  const northPole = new Vector3(...apply(EQ_TO_SCENE, [0, 0, 1]));
  for (const o of OBJECTS) {
    const center = new Vector3(...apply(EQ_TO_SCENE, unit(o.ra, o.dec)));
    const major = new Vector3().crossVectors(northPole, center).normalize()
      .applyAxisAngle(center, (90 - o.pa) * DEG);
    const minor = new Vector3().crossVectors(center, major);
    const radius = Math.tan(o.span * DEG * 0.82);
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      const p = center.clone().addScaledVector(major, radius * u).addScaledVector(minor, radius * o.ratio * v);
      positions.push(p.x, p.y, p.z);
      coords.push(u, v, o.galaxy ? 1 : o.span > 4 ? 0 : -1, o.ra);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute('aCoord', new BufferAttribute(new Float32Array(coords), 4));
  return new Mesh(geo, new ShaderMaterial({
    depthTest: false, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 aCoord;
      varying vec4 v;
      void main() {
        v = aCoord;
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec4 v;
      void main() {
        vec2 p = v.xy;
        float r = length(p);
        float f = sin(12.0*p.x + v.w + sin(8.0*p.y)) * cos(9.0*p.y + 2.0*sin(5.0*p.x));
        f += 0.4*sin(26.0*p.x + 15.0*p.y) * cos(23.0*p.y + v.w);
        vec3 c;
        if (v.z > 0.5) {
          float arms = sin(2.0*atan(p.y, p.x) + 7.0*log(r+0.1));
          c = vec3(0.15, 0.18, 0.23) * exp(-4.2*r) * (1.0 + 0.25*arms + 0.11*f)
            + vec3(0.36, 0.28, 0.17) * exp(-13.0*r);
        } else {
          vec3 tint = v.z < 0.0 ? vec3(0.19, 0.085, 0.13) : vec3(0.07, 0.086, 0.11);
          c = tint * exp(-5.8*r*r) * (0.8 + 0.44*f);
        }
        gl_FragColor = vec4(c * (1.0 - smoothstep(0.68, 1.0, r)), 1.0);
      }`,
  }));
}

export function createDeepSky(parent: Group) {
  const uniforms = {
    rotation: { value: new Matrix3() }, slope: { value: new Vector2() },
    sunDir: { value: new Vector3() }, gain: { value: 0 },
  };
  const zodiac = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    uniforms, depthTest: false, depthWrite: false, blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform mat3 rotation;
      uniform vec2 slope;
      varying vec3 ray;
      void main() {
        ray = rotation * vec3(position.xy * slope, -1.0);
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 ray;
      uniform vec3 sunDir;
      uniform float gain;
      void main() {
        vec3 dir = normalize(ray);
        float elong = max(0.0, 1.0 - dot(dir, sunDir));
        float width = 0.013 + 0.048 * exp(-5.0 * elong);
        float band = exp(-dir.y * dir.y / width);
        float cone = 0.12 + 0.88 * exp(-4.2 * elong);
        gl_FragColor = vec4(vec3(0.092, 0.078, 0.061) * band * cone * gain, 1.0);
      }`,
  }));
  for (const mesh of [zodiac, catalogHaze()]) {
    mesh.frustumCulled = false;
    mesh.renderOrder = -1000;
    parent.add(mesh);
  }
  return (camera: PerspectiveCamera, sun: Vector3) => {
    const tan = Math.tan(camera.fov * DEG / 2);
    uniforms.slope.value.set(tan * camera.aspect, tan);
    uniforms.rotation.value.setFromMatrix4(camera.matrixWorld);
    const dir = uniforms.sunDir.value.subVectors(sun, camera.position);
    const distance = dir.length() / AU_SCENE;
    dir.normalize();
    // Fade above the dust plane and outside the inner system.
    uniforms.gain.value = Math.exp(-8 * dir.y ** 2) / (1 + 0.18 * distance ** 2);
  };
}

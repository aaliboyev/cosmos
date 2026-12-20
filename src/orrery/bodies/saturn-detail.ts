import {
  DataTexture, DynamicDrawUsage, IcosahedronGeometry, InstancedBufferAttribute, InstancedBufferGeometry,
  LinearFilter, LinearMipmapLinearFilter, MathUtils, Mesh, Quaternion, RedFormat, RepeatWrapping,
  ShaderMaterial, Vector2, Vector3, type PerspectiveCamera,
} from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { SATURN_RINGS } from '../../data/rings';
import { CAMERA_GLSL } from '../real-light';
import { visuals } from '../visuals';
import { ICE_RANGE, MAX_ICE, ringRate, visitIce } from './ring-ice';
import type { Rings } from './rings';

// Mipmapped grain for unresolved ice and the frost on larger pieces.
function grainTexture() {
  const data = new Uint8Array(256 * 256);
  let seed = 11;
  for (let i = 0; i < data.length; i++) {
    seed = seed * 16807 % 2147483647;
    data[i] = seed >>> 23;
  }
  const tex = new DataTexture(data, 256, 256, RedFormat);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

const radius = SATURN_RINGS.planetRadiusKm.toFixed(1);
const vertexShader = /* glsl */`
  #include <common>
  #include <logdepthbuf_pars_vertex>
  attribute vec4 aIce, aStyle;
  uniform vec3 uEyeKm, uLight;
  varying vec3 vPoint, vNormal, vView;
  varying vec4 vStyle;
  varying float vShadow;
  void main() {
    float seed = aStyle.x;
    vec3 axis = normalize(fract(seed * vec3(23.2, 37.9, 12.6)) - 0.5);
    float a = seed * PI2;
    vec3 p = position * cos(a) + cross(axis, position) * sin(a)
      + axis * dot(axis, position) * (1.0 - cos(a));
    vec3 stretch = 0.55 + 0.51 * fract(seed * vec3(15.3, 6.1, 41.6));
    float facet = sin(dot(p, vec3(3.7, 4.3, 2.2)) + 21.0 * seed);
    float rough = sin(dot(p, vec3(-6.0, 3.0, 8.0)) - 45.0 * seed);
    vPoint = p * stretch * (1.0 + 0.16 * facet + 0.11 * rough);
    vNormal = p / stretch;
    vec3 center = uEyeKm + aIce.xyz;
    float miss = length(cross(center, uLight));
    vShadow = dot(center, uLight) < 0.0 ? smoothstep(0.97, 1.02, miss / ${radius}) : 1.0;
    vStyle = aStyle;
    vView = -(aIce.xyz + vPoint * aIce.w);
    vec3 view = mat3(modelViewMatrix) * (-vView / ${radius});
    gl_Position = projectionMatrix * vec4(view, 1.0);
    // The scene near plane is 39 km in true scale. Move just this draw's
    // clipping plane inwards, keeping w (and thus logarithmic depth) intact.
    gl_Position.z = -projectionMatrix[2][2] * gl_Position.w
                  + projectionMatrix[3][2] * 0.0001;
    #include <logdepthbuf_vertex>
  }`;

const fragmentShader = /* glsl */`
  #include <common>
  #include <logdepthbuf_pars_fragment>
  uniform vec3 uLight, uTint;
  uniform sampler2D uGrain;
  ${CAMERA_GLSL}
  uniform float uIce, uSolar;
  varying vec3 vPoint, vNormal, vView;
  varying vec4 vStyle;
  varying float vShadow;
  void main() {
    #include <logdepthbuf_fragment>
    vec3 face = normalize(cross(dFdx(vPoint), dFdy(vPoint)));
    vec3 N = normalize(mix(normalize(vNormal), face, 0.49));
    vec3 V = normalize(vView);
    float seed = vStyle.x;
    vec3 q = vPoint * (0.11 + 0.09 * seed) + seed;
    // Weight each projection by the facet normal to avoid streaks on edge-on faces.
    vec3 frost = vec3(texture2D(uGrain, q.yz).r, texture2D(uGrain, q.zx).r, texture2D(uGrain, q.xy).r) - 0.5;
    frost *= abs(face);
    N = normalize(N + frost.zxy * 0.45);
    float nl = dot(N, uLight);
    float diffuse = max((nl + 0.16) / 1.16, 0.0);
    float glint = pow(max(dot(N, normalize(V + uLight)), 0.0), 24.0);
    float rim = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.3);
    // Sun through thin edges, and soft fill from the surrounding ring.
    float direct = sqrt(vStyle.z);
    float forward = pow(max(0.0, dot(-V, uLight)), 3.0);
    float transmission = rim * (0.52 + forward) * smoothstep(-0.7, 0.2, nl);
    float fill = (0.17 + 0.08 * nl) * (0.4 + 0.6 * direct);
    vec3 ice = mix(uTint, vec3(0.76, 0.89, 1.0), 0.24 + 0.47 * seed);
    float frostiness = 0.86 + 0.34 * fract(61.2 * seed) + 0.23 * (frost.x + frost.y + frost.z);
    vec3 albedo = ice * vStyle.y * frostiness;
    vec3 sunlight = albedo * (1.95 * diffuse + transmission + 0.14 * rim) + vec3(0.29 * glint);
    vec3 col = albedo * 0.03 + vShadow * (albedo * fill + sunlight * direct);
    gl_FragColor = vec4(col, vStyle.w * uIce);
    if (uExposure > 0.0) {
      gl_FragColor.rgb = expose(vShadow * (albedo * fill + sunlight * direct) * uSolar);
      #include <colorspace_fragment>
    }
  }`;

function createIce(material: ShaderMaterial) {
  const base = mergeVertices(new IcosahedronGeometry(1, 1).deleteAttribute('uv').deleteAttribute('normal'));
  const geo = new InstancedBufferGeometry();
  geo.setIndex(base.index);
  geo.setAttribute('position', base.getAttribute('position'));
  const attr = () => new InstancedBufferAttribute(new Float32Array(MAX_ICE * 4), 4).setUsage(DynamicDrawUsage);
  const ice = attr(), style = attr();
  geo.setAttribute('aIce', ice);
  geo.setAttribute('aStyle', style);
  const mesh = new Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1; // over the unresolved, transparent dust
  const view = new Vector3(), rotation = new Quaternion();
  const data = new Float32Array(MAX_ICE * 8);
  const order: number[] = [];
  const depth = new Float32Array(MAX_ICE);
  let tanX = 0, tanY = 0;

  function collect(x: number, y: number, z: number, size: number, seed: number, albedo: number, light: number, fade: number) {
    view.set(x, y, z).applyQuaternion(rotation);
    const d = -view.z, pad = 1.5 * size;
    if (d < -pad || Math.abs(view.x) > (d + pad) * tanX + pad || Math.abs(view.y) > (d + pad) * tanY + pad) return;
    const i = order.length;
    order.push(i);
    depth[i] = x * x + y * y + z * z;
    const k = i * 8;
    data[k] = x; data[k + 1] = y; data[k + 2] = z; data[k + 3] = size;
    data[k + 4] = seed; data[k + 5] = albedo; data[k + 6] = light; data[k + 7] = fade;
  }

  function update(camera: PerspectiveCamera, tilt: Quaternion, seconds: number, profile: Uint8Array, eye: Vector3, sunY: number) {
    rotation.copy(camera.quaternion).invert().multiply(tilt);
    tanY = 1 / camera.projectionMatrix.elements[5];
    tanX = 1 / camera.projectionMatrix.elements[0];
    order.length = 0;
    visitIce(eye, seconds, profile, sunY, collect);
    // One back-to-front transparent draw. No per-particle scene nodes or
    // writes into the coarse solar-system depth buffer.
    order.sort((a, b) => depth[b] - depth[a]);
    geo.instanceCount = order.length;
    mesh.visible = order.length > 0;
    if (!mesh.visible) return;
    for (let i = 0; i < order.length; i++) {
      const k = order[i] * 8;
      ice.setXYZW(i, data[k], data[k + 1], data[k + 2], data[k + 3]);
      style.setXYZW(i, data[k + 4], data[k + 5], data[k + 6], data[k + 7]);
    }
    for (const a of [ice, style]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, order.length * 4);
      a.needsUpdate = true;
    }
  }
  return { mesh, update };
}

/** Called after the camera moves, including director poses. Only allocate
    the instanced buffers when actually approaching Saturn's rings. */
export function saturnDetail({ mesh, uniforms, sys }: Rings, tilt: Quaternion) {
  const original = mesh.material;
  const eye = new Vector3(), light = new Vector3(), inverse = new Quaternion();
  const uClose = { value: 0 }, uIce = { value: 0 };
  const spin = new Vector2();
  const params = {
    ...uniforms, uEyeKm: { value: eye }, uLight: { value: light }, uClose, uIce,
    uGrain: { value: null as DataTexture | null }, uSpin: { value: spin },
  };
  let plane: ShaderMaterial | undefined;
  let ice: ReturnType<typeof createIce> | undefined;
  let seconds = 0;

  return (camera: PerspectiveCamera, time: number, speed: number, dt: number) => {
    if (ice) ice.mesh.visible = false;
    mesh.material = original;
    if (!visuals.get().ringDetail) return;
    inverse.copy(tilt).invert();
    eye.subVectors(camera.position, uniforms.uCenter.value).applyQuaternion(inverse).multiplyScalar(sys.planetRadiusKm / mesh.scale.x);
    const r = Math.hypot(eye.x, eye.z);
    const distance = Math.hypot(eye.y, Math.max(0, sys.inner - r, r - sys.outer));
    uClose.value = 1 - MathUtils.smoothstep(distance, 90000, 160000);
    if (!uClose.value) return;
    light.subVectors(uniforms.uSun.value, uniforms.uCenter.value).normalize().applyQuaternion(inverse);
    params.uGrain.value ??= grainTexture();
    plane ??= new ShaderMaterial({
      uniforms: params, defines: { RING_DETAIL: 1 }, side: original.side, transparent: true, depthWrite: false,
      vertexShader: original.vertexShader, fragmentShader: original.fragmentShader,
    });
    mesh.material = plane;
    // At time lapse rates even the largest chunks cross several cells
    // per frame. Blend back to the time-averaged sheet instead of strobing.
    const slow = Math.abs(speed) <= 1;
    if (slow) seconds = time / 1000;
    const angle = ringRate(115000) * seconds;
    spin.set(Math.cos(angle), Math.sin(angle));
    uIce.value = MathUtils.clamp(uIce.value + (slow ? 1 : -1) * dt * 4, 0, 1);
    if (!uIce.value || distance > ICE_RANGE * 1.1) return;
    if (!ice) {
      ice = createIce(new ShaderMaterial({ uniforms: params, transparent: true, depthWrite: false, vertexShader, fragmentShader }));
      mesh.add(ice.mesh);
    }
    ice.update(camera, tilt, seconds, uniforms.uProfile.value.image.data as Uint8Array, eye, light.y);
  };
}

/* Rings as a lit particle layer: opacity from optical depth along the slant
   path, brightness from a thin-layer scattering model (dim when the Sun grazes
   the ring plane, as around equinox; the lit and unlit faces differ), and the
   planet's shadow computed analytically. */
import {
  ClampToEdgeWrapping, DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, Mesh, RGBAFormat, RingGeometry, ShaderMaterial,
  UnsignedByteType, Vector3, type Color,
} from 'three';
import { CAMERA_GLSL, type BodyLight } from '../real-light';
import type { RingSystem } from '../../data/rings';
import { ringlets } from './ringlets';

const PROFILE_W = 4096;

/** R: albedo, G: normal-incidence transmission exp(−τ), B: unused, A: 1 */
export function ringProfileTexture(sys: RingSystem): DataTexture {
  const data = new Uint8Array(PROFILE_W * 4);
  const span = sys.outer - sys.inner;
  // deterministic ringlet structure: the real rings are grooved at every scale
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const ripple = Array.from({ length: 64 }, () => [rand() * 900 + 60, rand() * Math.PI * 2, rand()]);
  for (let i = 0; i < PROFILE_W; i++) {
    const r = sys.inner + (i + 0.5) / PROFILE_W * span;
    let tau = 0, albedo = 0;
    for (const b of sys.bands) if (r >= b.from && r < b.to) { tau = Math.max(tau, b.tau); albedo = Math.max(albedo, b.albedo); }
    for (const g of sys.gaps) if (Math.abs(r - g.center) < g.width / 2) tau = 0;
    if (tau > 0.01) {
      let m = 0;
      for (const [k, ph, w] of ripple) m += Math.sin((r / span) * k + ph) * w;
      tau *= Math.max(0.25, 1 + 0.07 * m);
    }
    data[i * 4] = Math.round(Math.min(1, albedo) * 255);
    data[i * 4 + 1] = Math.round(Math.exp(-tau) * 255);
    data[i * 4 + 3] = 255;
  }
  const tex = new DataTexture(data, PROFILE_W, 1, RGBAFormat, UnsignedByteType);
  tex.wrapS = tex.wrapT = ClampToEdgeWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;   // ringlets alias badly at grazing angles otherwise
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export interface RingUniforms extends BodyLight {
  uProfile: { value: DataTexture };
  uSun: { value: Vector3 };        // world position of the Sun
  uCenter: { value: Vector3 };     // world position of the planet
  uNormal: { value: Vector3 };     // world ring-plane normal
  uInner: { value: number };       // world radii
  uOuter: { value: number };
  uPlanetR: { value: number };     // world equatorial radius, for the shadow
  uTint: { value: Color };
  uGain: { value: number };
}

export interface Rings {
  mesh: Mesh<RingGeometry, ShaderMaterial>;
  uniforms: RingUniforms;
  sys: RingSystem;
}

/** Ring mesh in the planet's equatorial plane (local xz), sized in planet radii. */
export function createRings(sys: RingSystem, uniforms: RingUniforms): Rings {
  const inner = sys.inner / sys.planetRadiusKm, outer = sys.outer / sys.planetRadiusKm;
  const geo = new RingGeometry(inner, outer, 256, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new ShaderMaterial({
    uniforms: uniforms as unknown as Record<string, { value: unknown }>,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    vertexShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vWPos;
      #ifdef RING_DETAIL
        varying vec3 vLocal;
        uniform float uClose;
      #endif
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
        #ifdef RING_DETAIL
          vLocal = position;
          // modelViewMatrix performs the large translation in double precision.
          gl_Position = mix(gl_Position, projectionMatrix * modelViewMatrix * vec4(position, 1.0), uClose);
        #endif
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_fragment>
      ${CAMERA_GLSL}
      uniform float uSolar;
      uniform vec3 uToSun;
      uniform sampler2D uProfile;
      uniform vec3 uSun, uCenter, uNormal, uTint;
      uniform float uInner, uOuter, uPlanetR, uGain;
      varying vec3 vWPos;
      #ifdef RING_DETAIL
        varying vec3 vLocal;
        uniform vec3 uEyeKm, uLight;
        uniform mat4 modelMatrix;
        uniform vec2 uSpin;
        uniform sampler2D uGrain;
        uniform float uClose, uIce;
        ${ringlets}
      #endif
      void main() {
        #include <logdepthbuf_fragment>
        vec3 rel = vWPos - uCenter;
        float r = length(rel);
        #ifdef RING_DETAIL
          vec3 localKm = vLocal * ${sys.planetRadiusKm.toFixed(1)};
          vec3 toEye = uEyeKm - localKm;
          float distanceKm = length(toEye);
          float rKm = length(localKm.xz);
          rel = mix(rel, mat3(modelMatrix) * vLocal, uClose);
          r = length(rel);
          vec3 V = normalize(mix(cameraPosition - vWPos, mat3(modelMatrix) * toEye / ${sys.planetRadiusKm.toFixed(1)}, uClose));
          vec3 L = normalize(mix(normalize(uSun - vWPos), normalize(mat3(modelMatrix) * uLight), uClose));
        #else
          vec3 V = normalize(cameraPosition - vWPos);
          vec3 L = normalize(uSun - vWPos);
        #endif
        float s = (r - uInner) / (uOuter - uInner);
        if (s < 0.0 || s > 1.0) discard;
        vec4 prof = texture2D(uProfile, vec2(s, 0.5));
        #ifdef RING_DETAIL
          float detail = uClose * (1.0 - smoothstep(10000.0, 94000.0, distanceKm));
          float variation = structure(rKm, localKm.xz, uSpin) * detail;
          // A co-orbiting bed of unresolved grains bridges the smooth
          // sheet and the individually shaded, shearing lanes.
          vec2 p = mat2(uSpin.x, uSpin.y, -uSpin.y, uSpin.x) * localKm.xz;
          float grain = texture2D(uGrain, p / 1550.0).r + texture2D(uGrain, p / 280.0).r - 1.0;
          variation += uIce * (1.0 - smoothstep(800.0, 4800.0, distanceKm)) * 0.78 * grain;
          prof.g = pow(prof.g, max(0.05, 1.0 + variation));
          prof.r *= 1.0 + 0.32 * variation;
        #endif
        float T0 = max(prof.g, 1e-4);
        if (uExposure > 0.0) L = uToSun;
        float muV = max(abs(dot(V, uNormal)), 0.015);
        float muS = max(abs(dot(L, uNormal)), 0.002);
        float alpha = 1.0 - pow(T0, 1.0 / muV);
        #ifdef RING_DETAIL
          // Retain unresolved dust under the coarser ice, then let the
          // individual bodies take over completely as the eye crosses.
          float resolved = 0.36 * (1.0 - smoothstep(280.0, 1820.0, distanceKm))
                         + 0.64 * (1.0 - smoothstep(60.0, 315.0, distanceKm));
          alpha *= 1.0 - uIce * resolved;
        #endif
        if (alpha < 0.003) discard;
        // Lommel–Seeliger reflection off the lit face; single-scattered diffuse
        // transmission through to the unlit face (thin parts glow, the B ring stays dark)
        float a = 1.0 / muS, b = 1.0 / muV;
        float Ts = pow(T0, a), Tv = pow(T0, b);
        bool sameSide = dot(V, uNormal) * dot(L, uNormal) > 0.0;
        float lit = sameSide
          ? 2.0 * muS / (muS + muV) * (1.0 - pow(T0, a + b))
          : 2.0 * (abs(b - a) < 1e-3 ? -log(T0) * a * Ts : a * (Ts - Tv) / (b - a));
        lit *= prof.r;
        lit += 0.6 * prof.r * pow(max(dot(-V, L), 0.0), 8.0) * (1.0 - T0);   // forward scattering
        // planet shadow: does the ray toward the Sun hit the planet?
        float along = dot(rel, L);
        float miss = sqrt(max(dot(rel, rel) - along * along, 0.0));
        float shadow = along < 0.0 ? smoothstep(0.97, 1.02, miss / uPlanetR) : 1.0;
        vec3 col = uTint * lit * shadow * uGain;
        gl_FragColor = vec4(col + uTint * 0.012, alpha);
        if (uExposure > 0.0) {
          gl_FragColor.rgb = expose(col * uSolar);
          #include <colorspace_fragment>
        }
      }`,
  });
  return { mesh: new Mesh(geo, mat), uniforms, sys };
}

import { AdditiveBlending, ShaderMaterial, type Vector3 } from 'three';
import type { BodyLight } from '../../real-light';
import { ECLIPSE_PARS, type EclipseUniforms } from '../eclipse';

export const AIR_RADIUS = 1.032;

export function earthAtmosphere(sun: { value: Vector3 }, aurora: { value: number }, eclipse: EclipseUniforms, light: BodyLight) {
  return new ShaderMaterial({
    uniforms: { uSolar: light.uSolar, uExposure: light.uExposure, uLocalSun: sun, uAurora: aurora, ...eclipse },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vPoint, vView, vWorld;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vPoint = position * ${AIR_RADIUS};
        // Keep the short view ray in Earth radii, even in true scale.
        vView = inverse(mat3(modelViewMatrix)) * -mv.xyz;
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_fragment>
      ${ECLIPSE_PARS}
      varying vec3 vPoint, vView, vWorld;
      uniform vec3 uLocalSun;
      uniform float uAurora, uSolar, uExposure;

      // Tilted magnetic dipole (roughly 80° N, 72° W). Folded, patchy
      // curtains with a fainter upper red emission, seen mostly on the night side.
      vec3 aurora(vec3 p, vec3 L) {
        vec3 n = normalize(p);
        float magnetic = dot(n, normalize(vec3(0.054, 0.985, 0.165)));
        float dark = smoothstep(0.04, 0.3, -dot(n, L));
        if (dark == 0.0 || abs(magnetic) < 0.83) return vec3(0.0);
        float a = atan(n.z - 0.165 * magnetic, n.x - 0.054 * magnetic);
        float wave = 4.0 * a + uAurora;
        float fold = 13.0 * a + 1.6 * sin(wave) - 2.0 * uAurora;
        float oval = abs(magnetic) - 0.92 + 0.012 * sin(wave) + 0.005 * sin(fold)
                   + 0.002 * sin(3.0 * fold + uAurora);
        float arc = 0.54 + 0.28 * sin(3.0 * a + uAurora) + 0.18 * cos(fold);
        float rays = 0.8 + 0.2 * sin(9.0 * fold + 3.0 * uAurora);
        return dark * arc * rays * (vec3(0.10, 0.49, 0.32) * exp(-pow2(oval * 125.0))
                                 + vec3(0.16, 0.045, 0.13) * exp(-pow2((oval - 0.012) * 85.0)));
      }

      void main() {
        #include <logdepthbuf_fragment>
        vec3 V = normalize(vView);
        float nearT = dot(vPoint, V);
        vec3 tangent = vPoint - nearT * V;
        float b2 = dot(tangent, tangent);
        // Stop at the first ground hit, otherwise integrate both halves of the limb.
        float farT = b2 < 1.0 ? sqrt(1.0 - b2) : -nearT;
        vec3 L = normalize(uLocalSun - tangent - max(farT, 0.0) * V);
        float cosTheta = -dot(V, L);
        float rayleigh = 0.75 * (1.0 + cosTheta * cosTheta);
        const float g = 0.72;
        float mie = (1.0 - g*g) / pow(1.0 + g*g - 2.0*g*cosTheta, 1.5);
        // Single scattering in exponential air. Heights in Earth radii,
        // coefficients given as vertical optical depths at sea level.
        const float H = 0.0021;
        const vec3 beta = vec3(0.048, 0.113, 0.263);
        vec3 radiance = vec3(0.0);
        const int steps = 12;
        float lastT = farT;
        for (int i = 1; i <= steps; i++) {
          float f = float(i) / float(steps);
          // Concentrate samples near the surface on rays through the disk.
          float t = mix(farT, nearT, b2 < 1.0 ? f*f : f);
          vec3 p = tangent + (t + lastT) * 0.5 * V;
          float h = max(0.0, length(p) - 1.0);
          float density = exp(-h / H);
          float mu = dot(normalize(p), L);
          // Curvature caps the slant column at the horizon. Below it the
          // solar ray passes through denser air down to its tangent point.
          float dip = min(mu, 0.0);
          float column = density * inversesqrt(mu*mu + 0.64*H);
          column *= exp(min(14.0, dip*dip / (2.0*H))) * (1.0 + smoothstep(0.0, 0.08, -mu));
          vec3 incident = exp(-beta * column) * smoothstep(-0.014, 0.006, sqrt(2.0*h) + mu);
          // The longest paths through aerosols pick up amber light.
          float dusk = exp(-pow2((mu - 0.015) * 13.0));
          vec3 air = beta * density;
          float haze = 0.036 * density * density * density;
          vec3 optical = (air + haze) * ((t - lastT) / H);
          vec3 transmit = exp(-optical);
          vec3 source = incident * (air * rayleigh + haze * mie) / max(air + haze, vec3(1e-8));
          source += incident * dusk * vec3(2.6, 0.60, 0.08);
          radiance = radiance * transmit + source * (1.0 - transmit);
          lastT = t;
        }

        // The scene blends additive shells in display space. Compress the
        // bright forward lobe and keep the overhead veil faint.
        float rim = smoothstep(0.76, 1.01, b2);
        vec3 exposure = mix(vec3(0.62), vec3(0.60, 0.88, 1.30), rim);
        float gain = uExposure > 0.0 ? uSolar * uExposure : 1.0;
        vec3 glow = (1.0 - exp(-radiance * exposure * gain)) * saturate(sunVisible(vWorld));
        const float auroraR = 1.019;
        if (b2 < auroraR * auroraR) {
          float a = sqrt(auroraR * auroraR - b2);
          float fade = smoothstep(0.0, 0.12, a);
          glow += fade * aurora(tangent + a * V, L);
          if (b2 > 1.0) glow += fade * aurora(tangent - a * V, L);
        }
        gl_FragColor = vec4(glow, 1.0);
      }`,
  });
}

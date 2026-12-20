/* Cloud motion in body-fixed coordinates. The mesh already carries the IAU
   rotation. Only the residual flow of the atmosphere belongs here. */
import {
  DataTexture, LinearFilter, LinearMipmapLinearFilter, MathUtils, RepeatWrapping, RGFormat,
  Vector3, Vector4, type MeshPhongMaterial, type MeshStandardMaterial,
} from 'three';
import { visuals } from '../visuals';

// Two independent, tileable fields shared by both planets. Mips filter out the
// smallest wisps at the limb and on the way back out to the system view.
let noise: DataTexture | undefined;
function weatherNoise() {
  const data = new Uint8Array(128 * 128 * 2);
  let seed = 317;
  for (let i = 0; i < data.length; i++) {
    seed = (seed * 16807) % 2147483647;
    data[i] = seed >>> 23;
  }
  const tex = new DataTexture(data, 128, 128, RGFormat);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

const MIN_RADIUS_PX = 36;
const cycle = (turns: number) => turns - Math.floor(turns);

// A brief double pulse within a longer storm. Its position and timing are
// derived from the date slot, so reverse playback retraces the same flashes.
function lightning(days: number, saturn: boolean, out: Vector3) {
  const slotsPerDay = saturn ? 2 : 7;
  const time = days * slotsPerDay;
  const slot = Math.floor(time);
  const age = (cycle(time) - 0.2 - 0.6 * cycle(slot * 0.754877666)) * 1440 / slotsPerDay;
  const pulse = (minutes: number) => Math.max(0, 1 - Math.abs(minutes)) ** 2;
  const latitude = (slot % 2 ? -1 : 1) * ((saturn ? 35 : 45) + 14 * cycle(slot * 0.41421356));
  out.set(cycle(slot * 0.618033989), 0.5 + latitude / 180, pulse(age / 3) + 0.55 * pulse(age - 4));
}

/** Extend the existing lit surface, including Saturn's ring shadow. */
export function createGiantWeather(name: string, mat: MeshStandardMaterial | MeshPhongMaterial) {
  if (name !== 'Jupiter' && name !== 'Saturn') return;
  const saturn = name === 'Saturn';
  const map = mat.map!;
  const originalWrap = map.wrapS;
  const surface = mat.onBeforeCompile;
  const key = mat.customProgramCacheKey();
  const phase = new Vector4(), flash = new Vector3();
  let enabled = false;

  mat.customProgramCacheKey = () => enabled ? key + ':weather:' + name : key;
  mat.onBeforeCompile = (shader, renderer) => {
    surface.call(mat, shader, renderer);
    // Three reuses the last uniform set when returning to a cached program.
    shader.uniforms.uWeather = { value: phase };
    shader.uniforms.uFlash = { value: flash };
    shader.uniforms.uWind = { value: noise };
    if (!enabled) return;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBody;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBody = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\n' + (saturn ? '#define SATURN\n' : '') + WEATHER)
      .replace('#include <map_fragment>', `
        if (uWeather.w > 0.0) {
          diffuseColor.rgb *= cloudDeck(vMapUv, normalize(vBody), totalEmissiveRadiance);
        } else {
          #include <map_fragment>
        }`);
  };

  return (days: number, radiusPx: number) => {
    // Defer shader compilation until the first close-up, then keep it
    // cached across zooms and bypass the weather branch on small disks.
    const show = visuals.get().giantWeather && (enabled || radiusPx > MIN_RADIUS_PX);
    if (enabled !== show) {
      enabled = show;
      if (enabled) noise ??= weatherNoise();
      // Let the sampler wrap the longitude, keeping derivatives continuous.
      map.wrapS = enabled ? RepeatWrapping : originalWrap;
      if (map.image) map.needsUpdate = true;
      mat.needsUpdate = true;
    }
    if (!enabled) return;
    phase.w = MathUtils.smoothstep(radiusPx, MIN_RADIUS_PX, 190);
    if (!phase.w) return;
    // Reduce in double precision before sending angles to the GPU.
    phase.x = cycle(days / (saturn ? 0.8 : 1.6));
    phase.y = 2 * Math.PI * cycle(days / (saturn ? 3.7 : 5.8));
    phase.z = 2 * Math.PI * cycle(days / (saturn ? 2.4 : 4.3));
    lightning(days, saturn, flash);
  };
}

const WEATHER = /* glsl */`
varying vec3 vBody;
uniform sampler2D uWind;
uniform vec4 uWeather; // flow cycle, vortex and wave angles, resolved detail
uniform vec3 uFlash;   // longitude, latitude (UV), intensity

mat2 turn(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, s, -s, c);
}

vec2 eddies(vec2 p) {
  vec2 n = texture2D(uWind, p).rg - 0.5;
  return n + 0.5 * (texture2D(uWind, 3.0 * p + 0.009 * n).rg - 0.5);
}

// Follow each jet with two overlapping cloud fields. Retire each field at
// zero weight before it can stretch too far. Integer repeats around longitude.
vec2 wisps(vec2 uv, float wind) {
  float t = uWeather.x;
  vec2 p = uv * vec2(1.0, 2.8);
  vec2 v = vec2(wind, 0.0);
  return mix(eddies(p - v * (t - 0.5)), eddies(p - v * (fract(t + 0.5) - 0.5)),
             0.5 + 0.5 * cos(PI2 * t));
}

vec3 cloudDeck(vec2 uv, vec3 body, inout vec3 emission) {
  float detail = uWeather.w;
  float lat = PI * (uv.y - 0.5);
  float r = length(body.xz);
  float belts = smoothstep(0.12, 0.45, r);
  float wave = uWeather.z;
  float spin = uWeather.y;
  vec3 tint = vec3(1.0);
  vec2 st = uv;

  // Alternating zonal currents and a faster equator. Only displace the
  // photographed deck by a few pixels, independent of the date range.
  #ifdef SATURN
    float jet = 0.28 * cos(14.0 * lat) + 1.5 * exp(-lat * lat * 14.0);
    float speed = 0.031;
  #else
    float jet = 0.62 * cos(12.0 * lat) - 0.32 * cos(22.0 * lat) + 0.64 * exp(-lat * lat * 38.0);
    float speed = 0.026;
  #endif
  vec2 n = wisps(uv, jet * speed);
  float drift = 0.0045 * jet * sin(wave) + 0.0016 * sin(18.0 * lat + spin);
  vec2 flow = vec2(-drift, 0.0) + n * vec2(0.0019, 0.001);

  #ifndef SATURN
    // The Red Spot is already in jupiter.webp at (750, 628) of 2048 x 1024.
    // Shelter the oval from shear and circulate filaments inside its rim.
    vec2 size = vec2(0.027, 0.025);
    vec2 offset = vec2(0.0018 * sin(wave), 0.0);
    vec2 q = (uv - vec2(0.3662, 0.3867) - offset) / size;
    float d = length(q);
    float rim = 1.0 - smoothstep(0.82, 1.55, d);
    vec2 curl = turn(-spin + 2.7 * d) * q;
    vec2 storm = eddies(curl * 0.065);
    flow = mix(flow, -offset + size * (turn(-0.23 * sin(spin) * rim) * q - q) + 0.00035 * storm, rim);
    tint += rim * (vec3(0.09, -0.075, -0.11) + 0.21 * storm.x);
  #endif
  st += detail * belts * flow;
  tint += belts * (0.095 * n.x + 0.043 * n.y);

  // Work in the tangent plane near the poles. The pattern converges to
  // one eye instead of squeezing a strip of longitude into a point.
  vec2 p = body.xz;
  float pole = 1.0 - smoothstep(0.18, 0.37, r);
  #ifdef SATURN
    if (body.y > 0.0) {
      // Distance along the nearest of six face normals, around 77° N.
      // Match the existing cap boundary near row 67 of saturn.webp.
      vec2 a = abs(turn(-0.053) * p);
      float h = max(a.x, dot(a, vec2(0.5, 0.8660254)));
      float edge = h - 0.197 + 0.006 * n.y;
      st.y += detail * pole * 0.67 * (r - h * 1.047) / PI;
      tint -= vec3(0.29, 0.16, 0.045) * (1.0 - smoothstep(-0.016, 0.009, edge));
      tint += 0.12 * exp(-pow2((edge - 0.009) / 0.011));
    }
  #else
    // Small circumpolar cyclones around Jupiter's central vortex. Work
    // relative to the nearest centre, fading out before the sector boundary.
    float sector = PI2 / (body.y > 0.0 ? 8.0 : 5.0);
    float angle = atan(p.y, p.x + 0.00001);
    float axis = sector * floor(angle / sector + 0.5);
    vec2 local = p - 0.133 * vec2(cos(axis), sin(axis));
    float radius = length(local);
    float cyclone = 1.0 - smoothstep(0.022, 0.05, radius);
    p += cyclone * (turn(2.4 - 45.0 * radius) * local - local);
    tint += cyclone * (0.10 - 0.32 * exp(-pow2(radius / 0.018)));
  #endif
  vec2 swirl = turn(12.0 * length(p) + sign(body.y) * spin) * p;
  vec2 vortex = eddies(swirl * 0.46);
  float eye = r + 0.009 * vortex.y;
  tint += pole * (0.21 * vortex.x + 0.08 * vortex.y);
  tint -= 0.37 * (1.0 - smoothstep(0.008, 0.04, eye));
  tint += 0.13 * exp(-pow2((eye - 0.044) / 0.013));

  if (uFlash.z > 0.0) {
    float night = 1.0 - smoothstep(-0.35, 0.0, dot(normalize(vWNormal), normalize(uSun - vWPos)));
    vec2 delta = uv - uFlash.xy;
    delta.x = (fract(delta.x + 0.5) - 0.5) * 2.0 * r;
    vec2 spot = delta / vec2(0.0033, 0.0026) + 0.4 * n;
    float glow = exp(-dot(spot, spot)) + 0.15 * exp(-0.15 * dot(spot, spot));
    emission += vec3(0.16, 0.20, 0.26) * glow * night * detail * uFlash.z * (1.0 + n.y);
  }
  return texture2D(map, st).rgb * mix(vec3(1.0), tint, detail);
}
`;

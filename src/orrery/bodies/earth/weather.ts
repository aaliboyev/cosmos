import { Vector2, Vector3 } from 'three';

// Absolute sim time, with phases reduced before sending floats to the GPU.
// Keep the integral storm seed separate so a sub-second flash survives date jumps.
export function weatherClock() {
  return { uWind: { value: new Vector3() }, uStorm: { value: new Vector2() }, uAurora: { value: 0 } };
}

export function setWeatherTime(clock: ReturnType<typeof weatherClock>, days: number) {
  const cycle = (period: number) => days / period - Math.floor(days / period);
  const tau = 2 * Math.PI;
  clock.uWind.value.set(cycle(52), tau * cycle(7.3), tau * cycle(3.7));
  clock.uAurora.value = tau * cycle(0.071);
  const slot = days * 14400; // six seconds
  clock.uStorm.value.set(Math.floor(slot) & 0xffff, (slot - Math.floor(slot)) * 6);
}

export const CLOUD_RADIUS = 1.004;

// Same evolving field on the cloud layer and on the ground's ray toward the Sun.
// Longitude wraps. Use explicit gradients so the moving seam doesn't blur at ±180°.
export const WEATHER = /* glsl */`
uniform vec3 uWind, uLocalSun;
uniform vec2 uStorm;
uniform sampler2D uClouds;
varying vec3 vLocal;
const float cloudRadius = ${CLOUD_RADIUS};

vec2 weatherUV(vec3 n) {
  float lon = atan(-n.z, n.x);
  float lat = asin(clamp(n.y, -1.0, 1.0));
  float wave = sin(5.0 * lon + 8.0 * n.y + uWind.y);
  float jet = sin(10.0 * n.y + 0.35 * wave);
  return vec2(0.5 + lon / PI2 - uWind.x + 0.014 * jet * sin(uWind.y) + 0.003 * wave,
              0.5 + lat / PI + 0.006 * cos(lat) * sin(6.0 * lon - uWind.z + 2.0 * jet));
}

float coverage(vec2 uv) {
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  dx.x -= round(dx.x);
  dy.x -= round(dy.x);
  float base = textureGrad(uClouds, vec2(fract(uv.x), uv.y), dx, dy).a;
  vec2 drift = vec2(0.027 * sin(uWind.z), 0.015 * cos(uWind.y));
  float front = textureGrad(uClouds, vec2(fract(uv.x + drift.x), uv.y + drift.y), dx, dy).a;
  return min(1.0, 1.22 * base + 0.36 * front);
}

// Spectral reddening of direct sunlight along the grazing path. Leave the
// reference maps' overhead lighting intact and the unlit hemisphere alone.
vec3 sunlight(float mu) {
  float air = inversesqrt(mu * mu + 0.003) - 1.0;
  return mix(vec3(1.0), exp(-vec3(0.015, 0.066, 0.15) * air), smoothstep(-0.05, 0.04, mu));
}
`;

export const SEASONS = /* glsl */`
  vec3 earthN = normalize(vLocal);
  vec3 earthL = normalize(uLocalSun - earthN);
  float muSun = dot(earthN, earthL);
  // Solar declination already incorporates the simulated date and axial tilt.
  float summer = clamp(normalize(uLocalSun).y / 0.398, -1.0, 1.0) * sign(earthN.y);
  float land = 1.0 - smoothstep(0.05, 0.65, specularStrength);
  // Keep the painted Tashkent dot and its white ring out of seasonal grading.
  land *= smoothstep(0.0045, 0.006, length((vMapUv - vec2(0.69233, 0.7295)) * vec2(1.0, 0.5)));
  float latitude = abs(earthN.y);
  vec3 albedo = diffuseColor.rgb;
  float plants = smoothstep(0.0, 0.025, albedo.g - 0.78 * albedo.r) * land
               * smoothstep(0.2, 0.62, latitude) * (1.0 - smoothstep(0.08, 0.24, albedo.b));
  diffuseColor.rgb *= 1.0 + plants * summer * vec3(-0.10, 0.22, -0.05);
  // The base mosaic already shows northern winter. Recede bright snow on
  // boreal land in summer, excluding the Greenland ice sheet and high Arctic.
  float greenland = 1.0 - smoothstep(0.15, 0.24, distance(earthN, vec3(0.23, 0.95, 0.22)));
  float region = sin(26.0 * earthN.z + 11.0 * earthN.x) + 0.5 * cos(61.0 * earthN.x - 34.0 * earthN.z);
  float north = earthN.y + 0.015 * region;
  float boreal = smoothstep(0.58, 0.67, north) * (1.0 - smoothstep(0.93, 0.98, north));
  float thaw = land * boreal * (1.0 - greenland) * smoothstep(-0.18, 0.86, summer);
  thaw *= smoothstep(0.06, 0.34, albedo.b) * smoothstep(0.58, 0.96, albedo.b / max(albedo.r, 0.001));
  vec3 forest = vec3(0.032, 0.066, 0.018) * (1.0 + 0.19 * region) + 0.045 * albedo;
  vec3 steppe = vec3(0.10, 0.083, 0.037) + 0.094 * albedo;
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(steppe, forest, smoothstep(0.68, 0.83, north)), thaw);
  // Broken snow line: use the map's brightness and regional undulations.
  float snowLine = 0.91 + summer * 0.15 + 0.024 * region;
  float snow = smoothstep(snowLine - 0.09, snowLine + 0.06, latitude + min(albedo.g, 0.24) * 0.36);
  diffuseColor.rgb += land * snow * max(vec3(0.0), vec3(0.38, 0.45, 0.54) - albedo) * 0.64;
`;

export const CLOUD_SHADOW = /* glsl */`
  // Positive root of |N + tL|² = cloudRadius². A lower Sun casts a longer
  // shadow. Compute UV derivatives even on the night side for stable mipmaps.
  float tCloud = sqrt(muSun * muSun + cloudRadius * cloudRadius - 1.0) - muSun;
  float shadow = coverage(weatherUV(normalize(earthN + earthL * tCloud)));
  float viewCos = max(dot(normalize(vViewPosition), normalize(vNormal)), 0.0);
  vec3 throughAir = exp(-vec3(0.055, 0.095, 0.14) * (inversesqrt(viewCos*viewCos + 0.012) - 1.0));
  vec3 direct = throughAir * sunlight(muSun) * (1.0 - 0.62 * shadow * smoothstep(0.0, 0.12, muSun));
  reflectedLight.directDiffuse *= direct;
  reflectedLight.directSpecular *= direct;
`;

export const CLOUD_COLOR = /* glsl */`
  vec3 earthN = normalize(vLocal);
  float muSun = dot(earthN, normalize(uLocalSun - earthN * cloudRadius));
  vec2 field = weatherUV(earthN);
  float density = coverage(field);
  diffuseColor.a *= density;
`;

export const STORMS = /* glsl */`
  reflectedLight.directDiffuse *= sunlight(muSun);
  // Isolated double pulses in thick low-latitude clouds. Cell centres travel
  // with the cloud map. Pulse tails vanish before the next seed is chosen.
  if (muSun < 0.0 && density > 0.24 && abs(earthN.y) < 0.72) {
    vec2 tile = vec2(fract(field.x), field.y) * vec2(96.0, 48.0);
    vec2 id = floor(tile) + vec2(mod(uStorm.x, 256.0), floor(uStorm.x / 256.0));
    float seed = rand(id);
    float age = uStorm.y - 0.45 - 5.0 * rand(id.yx + 7.2);
    float pulse = exp(-pow2(age * 16.0)) + 0.46 * exp(-pow2((age - 0.19) * 12.0));
    vec2 offset = fract(tile) - 0.5;
    float flash = pulse * exp(-dot(offset, offset) * 34.0) * step(0.965, seed);
    flash *= smoothstep(0.24, 0.60, density) * smoothstep(0.0, 0.24, -muSun)
           * (1.0 - smoothstep(0.56, 0.72, abs(earthN.y)));
    totalEmissiveRadiance += vec3(0.62, 0.73, 1.0) * flash;
  }
`;

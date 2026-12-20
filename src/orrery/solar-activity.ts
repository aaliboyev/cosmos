/* Illustrative solar weather in the rotating photosphere's frame. Each region
   grows a pair of spots and a bundle of field lines. A short flare heats the
   footpoints and sometimes lifts a front of plasma out of the same bundle.
   All phases come directly from sim days, including on seeks and in reverse. */
import {
  AdditiveBlending, BackSide, InstancedBufferGeometry, MathUtils, Mesh, PlaneGeometry,
  ShaderMaterial, Sphere, SphereGeometry, Vector2, Vector3, Vector4,
} from 'three';

const REGIONS = 10;
const STRANDS = 6;
const SAMPLES = 64;
const SHELL = 3.6;
const TAU = 2 * Math.PI;

const vectors = () => Array.from({ length: REGIONS }, () => new Vector4());

/** Reuse the same solar-local coordinates in the disk and plasma shaders. */
export function solarRegions() {
  const centers = vectors(), axes = vectors(), motion = vectors();
  const east = new Vector3(), north = new Vector3(), radial = new Vector3();
  return {
    centers, axes, motion,
    update(days: number) {
      for (let i = 0; i < REGIONS; i++) {
        const lifetime = 14 + i % 5;
        const cycle = days / lifetime + i * 0.618;
        const turn = Math.floor(cycle);
        const age = cycle - turn;
        const seed = turn * 2.4 + i * 17.3;
        const lon = TAU * i / REGIONS + 0.23 * Math.sin(seed);
        const lat = (i % 2 ? 1 : -1) * (0.32 + 0.2 * Math.cos(1.7 * seed));
        const tilt = 0.8 * Math.sin(seed * 3.1);
        radial.set(Math.cos(lon) * Math.cos(lat), Math.sin(lat), -Math.sin(lon) * Math.cos(lat));
        east.set(-Math.sin(lon), 0, -Math.cos(lon));
        north.crossVectors(radial, east);
        east.multiplyScalar(Math.cos(tilt)).addScaledVector(north, Math.sin(tilt));
        const strength = MathUtils.smoothstep(age, 0, 0.24) * (1 - MathUtils.smoothstep(age, 0.65, 1));
        const span = 0.066 + 0.033 * Math.sin(2.8 * seed);
        centers[i].set(radial.x, radial.y, radial.z, strength);
        // Time since peak in days. Rise faster than the decay, then let a
        // minority of flares launch a widening front over the next ~16 hours.
        const since = (age - (0.46 + 0.13 * Math.sin(seed))) * lifetime;
        const flare = MathUtils.smoothstep(since, -0.055, 0) * (1 - MathUtils.smoothstep(since, 0, 0.2));
        axes[i].set(east.x * span, east.y * span, east.z * span, flare);
        const front = (turn + i) % 4 === 0 && since > 0 && since < 0.67 ? since / 0.67 : 0;
        motion[i].set(age * TAU * 24, front, 0.12 + 0.07 * Math.cos(4.8 * seed), seed % TAU);
      }
    },
  };
}

const regionUniforms = /* glsl */`
  uniform vec4 uCenter[${REGIONS}]; // radial direction, strength
  uniform vec4 uAxis[${REGIONS}];   // half separation, flare
`;

export const sunspots = /* glsl */`
  ${regionUniforms}
  uniform bool uActive;

  // A dark umbra inside a ragged, softer penumbra.
  float spot(float d, float blur) {
    return 0.43 * (1.0 - smoothstep(0.52 - blur, 1.12 + blur, d))
         + 0.46 * (1.0 - smoothstep(0.28 - blur, 0.49 + blur, d));
  }

  vec3 photosphere(vec3 col, vec3 p) {
    float px = length(fwidth(p));
    float detail = 1.0 - smoothstep(0.018, 0.065, px);
    for (int i = 0; i < ${REGIONS}; i++) {
      vec3 n = uCenter[i].xyz;
      if (dot(n, p) < 0.976) continue;
      vec3 a = uAxis[i].xyz;
      float strength = uCenter[i].w * detail;
      float size = (0.008 + 0.21 * length(a)) * (0.55 + 0.45 * strength);
      vec3 lead = p - normalize(n + a);
      vec3 trail = p - normalize(n - a);
      float scale = (0.76 + 0.48 * noise(p * 165.0)) / size;
      vec3 side = normalize(cross(n, a)) * size;
      float d = min(length(lead), 2.4 * length(lead + 0.3 * a - 0.68 * side));
      d = min(d, min(1.55 * length(trail), 2.8 * length(trail - 0.23 * a + 0.58 * side)));
      col *= 1.0 - strength * spot(d * scale, 0.38 * px / size);
      float flash = exp(-dot(lead, lead) * 420.0) + exp(-dot(trail, trail) * 650.0);
      col += vec3(1.8, 1.3, 0.8) * flash * uAxis[i].w * strength;
    }
    return col;
  }
`;

const coronaVertex = /* glsl */`
  #include <common>
  #include <logdepthbuf_pars_vertex>
  varying vec3 vP, vEye;
  void main() {
    vP = position;
    vEye = inverse(modelViewMatrix)[3].xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    #include <logdepthbuf_vertex>
  }
`;

const coronaFragment = /* glsl */`
  #include <common>
  #include <logdepthbuf_pars_fragment>
  varying vec3 vP, vEye;
  uniform vec2 uFlow;

  float hash(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  float field(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  void main() {
    #include <logdepthbuf_fragment>
    // Closest point on the view ray, in solar radii. Sample a continuous
    // directional field there so the streamers turn with the Sun at any zoom.
    vec3 ray = normalize(vP - vEye);
    vec3 foot = vP - ray * dot(vP, ray);
    float r = length(foot);
    float px = fwidth(r);
    if (dot(vEye, ray) >= 0.0 || r < 0.99 || r > 3.45) discard;
    float h = max(r - 1.0, 0.0);
    vec3 n = foot / r;
    float wind = field(3.5 * n + vec3(uFlow, 0.0));
    vec3 q = normalize(n + h * vec3(0.14 * (wind - 0.5), 0.095 * n.y, 0.045 * uFlow.x));
    float fan = field(6.5 * q + vec3(0.0, uFlow * 0.45));
    float rays = field(32.0 * q + 1.8 * wind);
    float silk = field(128.0 * q + 3.0 * rays);
    float striae = mix(rays, silk, 0.48 * (1.0 - smoothstep(0.004, 0.019, px)));
    striae = mix(striae, 0.5, smoothstep(0.02, 0.08, px));
    float streamer = smoothstep(0.29, 0.95, fan * 0.67 + wind * 0.33);
    float light = (0.035 + 0.24 * streamer) * (0.34 + 1.2 * striae)
                * exp(-h * (3.5 - 2.1 * streamer));
    light *= (1.0 - smoothstep(1.7, 2.45, h)) * (1.0 - smoothstep(0.08, 0.45, px));
    gl_FragColor = vec4(mix(vec3(1.0, 0.66, 0.36), vec3(1.0, 0.93, 0.83), smoothstep(0.0, 0.8, h)), light);
    #include <colorspace_fragment>
  }
`;

// Soft overlapping knots follow each field line. Strands share footpoints
// and diverge at the summit. One draw for all the prominences and eruptions.
const plasmaVertex = /* glsl */`
  #include <common>
  #include <logdepthbuf_pars_vertex>
  ${regionUniforms}
  uniform vec4 uMotion[${REGIONS}]; // phase, ejection progress, height, seed
  varying vec3 vGlow;
  varying vec2 vUv;

  void main() {
    int strand = gl_InstanceID / ${SAMPLES};
    int i = strand / ${STRANDS * 2};
    bool eject = strand % ${STRANDS * 2} >= ${STRANDS};
    float k = float(strand % ${STRANDS});
    vec3 n = uCenter[i].xyz, axis = uAxis[i].xyz;
    float strength = uCenter[i].w, flare = uAxis[i].w;
    vec4 motion = uMotion[i];
    if (eject && motion.y == 0.0) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    float t = float(gl_InstanceID % ${SAMPLES}) / ${SAMPLES - 1}.0;
    float arch = sin(PI * t), along = -cos(PI * t);
    float phase = motion.x + 2.3 * k + motion.w;
    float wave = sin(3.0 * PI * t + phase) + 0.4 * sin(9.0 * PI * t - phase);
    float height = motion.z * (0.53 + 0.105 * k) * (0.75 + 0.25 * strength + 0.45 * flare);
    float width = 0.016 + 0.003 * sin(phase) + 0.014 * flare;
    float opacity = strength * (0.19 + 0.08 * flare);
    vec3 across = normalize(cross(n, axis));
    vec3 p = normalize(n + along * axis);
    if (eject) {
      // An expanding dome of filaments, spread around the radial axis so
      // even a side view sees a broad, translucent leading edge.
      float age = motion.y;
      opacity *= arch * arch * smoothstep(0.0, 0.12, age) * (1.0 - smoothstep(0.16, 1.0, age)) * 0.44;
      float angle = (k - 2.5) * 0.47;
      vec3 spread = (normalize(axis) * cos(angle) + across * sin(angle)) * age * 1.54;
      p += spread * arch * along;
      height += age * (1.91 + 0.16 * sin(4.0 * k));
      width += age * 0.24;
    }
    p += arch * (n * height * (1.0 + 0.05 * wave) + across * (0.006 * wave + 0.007 * (k - 2.5)));
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vec3 view = normalize(mv.xyz);
    float radius = length(modelViewMatrix[0].xyz);
    float impact = length(cross(modelViewMatrix[3].xyz, view)) / radius;
    // Fade when flying through a loop, before individual knots fill the view.
    float fade = smoothstep(1.0, 6.0, -mv.z / (radius * width));
    width *= fade;
    opacity *= fade;
    // Against the photosphere the plasma is almost lost in the glare.
    opacity *= mix(0.025, 1.0, smoothstep(0.99, 1.015, impact));
    vUv = position.xy;
    mv.xy += position.xy * radius * width;
    float knot = 0.5 + 0.5 * sin(t * 23.0 - 2.0 * phase);
    vGlow = vec3(opacity * (0.6 + 0.4 * knot), flare, eject ? 1.0 : 0.0);
    gl_Position = projectionMatrix * mv;
    #include <logdepthbuf_vertex>
  }
`;

const plasmaFragment = /* glsl */`
  #include <common>
  #include <logdepthbuf_pars_fragment>
  varying vec3 vGlow;
  varying vec2 vUv;
  void main() {
    #include <logdepthbuf_fragment>
    float d = dot(vUv, vUv);
    float core = exp(-12.0 * d);
    float alpha = (0.62 * core + 0.38 * exp(-4.0 * d)) * vGlow.x;
    vec3 hot = mix(vec3(1.0, 0.16, 0.04), vec3(1.0, 0.94, 0.72), core * 0.33 + 0.67 * vGlow.y);
    gl_FragColor = vec4(mix(hot, vec3(1.0, 0.74, 0.48), vGlow.z), alpha);
    #include <colorspace_fragment>
  }
`;

export function createSolarActivity() {
  const regions = solarRegions();
  const uniforms = {
    uActive: { value: false },
    uCenter: { value: regions.centers },
    uAxis: { value: regions.axes },
  };
  const flow = { value: new Vector2() };
  const corona = new Mesh(new SphereGeometry(SHELL, 48, 24), new ShaderMaterial({
    uniforms: { uFlow: flow }, vertexShader: coronaVertex, fragmentShader: coronaFragment,
    side: BackSide, transparent: true, depthWrite: false, blending: AdditiveBlending,
  }));
  const quad = new PlaneGeometry(2, 2);
  const geometry = new InstancedBufferGeometry();
  geometry.setIndex(quad.index);
  geometry.setAttribute('position', quad.attributes.position);
  geometry.instanceCount = REGIONS * STRANDS * 2 * SAMPLES;
  geometry.boundingSphere = new Sphere(new Vector3(), SHELL);
  const plasma = new Mesh(geometry, new ShaderMaterial({
    uniforms: { ...uniforms, uMotion: { value: regions.motion } },
    vertexShader: plasmaVertex, fragmentShader: plasmaFragment,
    transparent: true, depthWrite: false,
  }));
  corona.renderOrder = 2;
  plasma.renderOrder = 3;
  // The scene picks recursively. Only the solid photosphere is clickable.
  corona.raycast = plasma.raycast = () => {};
  corona.visible = plasma.visible = false;
  return {
    uniforms, corona, plasma,
    update(enabled: boolean, days: number) {
      uniforms.uActive.value = corona.visible = plasma.visible = enabled;
      if (!enabled) return;
      regions.update(days);
      flow.value.set(Math.cos(days * 0.68), Math.sin(days * 0.68));
    },
  };
}

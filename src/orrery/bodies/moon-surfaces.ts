import {
  AdditiveBlending, DoubleSide, Mesh, PlaneGeometry, RepeatWrapping, ShaderMaterial, SRGBColorSpace,
  TextureLoader, Vector3, type MeshStandardMaterial, type SphereGeometry, type Texture,
} from 'three';
import { orbitPointKm, type MoonElements } from '../../physics/moons';
import { eclipticToScene } from '../scale';

// Vite embeds these URLs in the standalone page. Only decode on first use.
const maps = import.meta.glob<string>('../../assets/moons/*.webp', { eager: true, import: 'default' });

/** The orbit is fixed in the mean-elements model. The Voyager maps of Triton
    and the Uranian satellites use IAU north, opposite their spin. The New
    Horizons map of Charon instead uses the right-hand (positive spin) pole. */
function mapNorth(el: MoonElements): Vector3 {
  const at = (angle: number) => eclipticToScene(orbitPointKm(el, angle, false, { x: 0, y: 0, z: 0 }));
  const pole = at(0).cross(at(Math.PI / 2)).normalize();
  if (el.parent === 'Uranus' || el.name === 'Triton') pole.negate();
  return pole;
}

export function moonSurface(
  el: MoonElements, mesh: Mesh<SphereGeometry, MeshStandardMaterial>, sun: { value: Vector3 },
): ((enabled: boolean) => void) | null {
  const url = maps[`../../assets/moons/${el.name.toLowerCase()}.webp`];
  if (!url) return null;

  const mat = mesh.material;
  const { map, bumpMap } = mat;
  const color = mat.color.clone(), up = mesh.up.clone(), north = mapNorth(el);
  let texture: Texture | undefined;
  let plume: Mesh | undefined;

  return enabled => {
    if (enabled && !texture) {
      texture = new TextureLoader().load(url);
      texture.colorSpace = SRGBColorSpace;
      texture.wrapS = RepeatWrapping;
      texture.anisotropy = 4;
      if (el.name === 'Enceladus') {
        plume = polarPlume(sun);
        mesh.add(plume);
      }
    }
    // Preserve Titan's limb shader and haze. The mosaics include display
    // tints and sometimes baked lighting, and aren't elevation measurements.
    mat.map = enabled ? texture! : map;
    mat.bumpMap = enabled ? null : bumpMap;
    if (enabled) mat.color.setScalar(1);
    else mat.color.copy(color);
    mat.needsUpdate = true;
    mesh.up.copy(enabled ? north : up);
    if (plume) plume.visible = enabled;
  };
}

/** A faint fan of backlit ice at Enceladus's south pole. The sheet turns
    around the polar axis to face the viewer. No individual vents implied. */
function polarPlume(sun: { value: Vector3 }): Mesh {
  const fan = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({
    uniforms: { uSun: sun },
    transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide,
    vertexShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_vertex>
      uniform vec3 uSun;
      varying vec2 vFan;
      varying float vLight;
      void main() {
        vec3 center = modelViewMatrix[3].xyz;
        vec3 eye = normalize(-center);
        vec3 axis = -modelViewMatrix[1].xyz;
        vec3 across = cross(axis, eye);
        vec3 light = normalize(mat3(viewMatrix) * (uSun - modelMatrix[3].xyz));
        float phase = 0.25 + 0.75 * pow(max(0.0, -dot(eye, light)), 2.0);
        vLight = phase * smoothstep(-0.55, 0.05, dot(normalize(axis), light));
        vFan = vec2(uv.x * 2.0 - 1.0, uv.y);
        vec3 p = center + axis * (0.99 + 0.29 * uv.y) + across * vFan.x * 0.25;
        gl_Position = projectionMatrix * vec4(p, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_fragment>
      varying vec2 vFan;
      varying float vLight;
      void main() {
        #include <logdepthbuf_fragment>
        float width = 0.22 + 0.78 * vFan.y;
        float glow = 1.0 - smoothstep(0.0, width, abs(vFan.x));
        glow *= smoothstep(0.0, 0.06, vFan.y) * pow(1.0 - vFan.y, 2.0);
        gl_FragColor = vec4(0.66, 0.84, 1.0, glow * vLight * 0.68);
      }`,
  }));
  fan.raycast = () => {};
  return fan;
}

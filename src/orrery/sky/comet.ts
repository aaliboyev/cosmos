import {
  AdditiveBlending, BufferGeometry, DoubleSide, Group, LineLoop, LineBasicMaterial, Mesh,
  PlaneGeometry, ShaderMaterial, Sprite, SpriteMaterial, Vector3, type PerspectiveCamera,
} from 'three';
import type { RigBody } from '../../shared/camera';
import { distScene, isTrueScale, trueRadius } from '../scale';
import { glowTex } from '../textures';
import { cometFrame, ENCKE, enckeAt, PERIOD, PERIHELION } from './encke';
import { solarIrradiance, type Exposure } from '../real-light';
import { rockGeometry, rockMaterial } from './rocks';

// Camera-facing cross sections, swept along distinct 3D spines in the orbital plane.
function tail(ion: boolean, radial: Vector3, trailing: Vector3) {
  const uniforms = {
    radial: { value: radial }, trailing: { value: trailing }, extent: { value: 1 },
    ion: { value: ion }, strength: { value: 1 },
  };
  const mesh = new Mesh(new PlaneGeometry(1, 1, 48, 1), new ShaderMaterial({
    uniforms, transparent: true, side: DoubleSide, depthWrite: false, blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      uniform vec3 radial, trailing;
      uniform float extent;
      uniform bool ion;
      varying vec2 v;
      void main() {
        float t = uv.x;
        v = vec2(t, 2.0 * uv.y - 1.0);
        vec3 axis = ion ? radial : 0.68 * radial + trailing * (0.09 + 0.37 * t);
        vec3 tangent = ion ? radial : axis + trailing * 0.37 * t;
        vec3 p = mat3(modelViewMatrix) * (extent * t * axis) + modelViewMatrix[3].xyz;
        vec3 side = cross(mat3(modelViewMatrix) * tangent, normalize(p));
        float width = extent * (0.012 + (ion ? 0.054 : 0.22) * t);
        p += side / max(length(side), 0.001) * width * v.y;
        gl_Position = projectionMatrix * vec4(p, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float strength;
      uniform bool ion;
      varying vec2 v;
      void main() {
        #include <logdepthbuf_fragment>
        float t = v.x, y = v.y;
        float filaments = sin(25.0 * y + 2.0 * sin(t * 13.0)) + sin(42.0 * y - 9.0 * t);
        float density = exp(-5.0 * y * y) + (ion ? 0.7 : 0.3) * exp(-45.0 * y * y);
        density *= 1.0 + (ion ? 0.13 : 0.045) * filaments;
        vec3 tint = ion ? vec3(0.32, 0.65, 1.0) : vec3(1.0, 0.86, 0.66);
        gl_FragColor = vec4(tint, strength * density * pow(1.0 - t, 1.6) * 0.54);
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.material.forceSinglePass = true;
  return { mesh, uniforms };
}

export function createComet(parent: Group, exposure: Exposure) {
  const head = new Group();
  const nucleus = new Mesh(rockGeometry(2, 25), rockMaterial(exposure));
  nucleus.userData.body = ENCKE.name;
  const coma = new Sprite(new SpriteMaterial({
    map: glowTex([[0, '#fff'], [0.045, '#ebfffaff'], [0.15, '#a3ffed80'], [0.43, '#75fadd27'], [1, '#5bead000']]),
    blending: AdditiveBlending, transparent: true, depthWrite: false,
  }));
  const radial = new Vector3(), trailing = new Vector3();
  const ion = tail(true, radial, trailing), dust = tail(false, radial, trailing);
  head.add(nucleus, coma, dust.mesh, ion.mesh);
  const orbit = new LineLoop(new BufferGeometry(), new LineBasicMaterial({ color: 0x527771, transparent: true, opacity: 0.44 }));
  parent.add(head, orbit);
  let linear: boolean | undefined;
  let au = 0, activity = 0, extent = 0;
  const body: RigBody = {
    name: ENCKE.name, position: head.position, radiusKm: ENCKE.radiusKm,
    radius: () => nucleus.scale.x,
    frameRadius: () => Math.max(extent * 0.78, nucleus.scale.x * 2),
    // Use the transverse axis as the camera pole to see both tails in plan.
    pole: out => out.copy(trailing).addScaledVector(radial, -0.06), phaseDeg: -73,
  };

  return {
    body, nucleus,
    get au() { return au; },
    update(time: number, sun: Vector3, showOrbit: boolean) {
      if (linear !== isTrueScale()) {
        linear = isTrueScale();
        const points = Array.from({ length: 768 }, (_, k) => {
          const p = enckeAt(PERIHELION + PERIOD * k / 768);
          return p.setLength(distScene(p.length()));
        });
        orbit.geometry.setFromPoints(points);
        orbit.geometry.computeBoundingSphere();
        nucleus.scale.setScalar(linear ? trueRadius(ENCKE.radiusKm) : ENCKE.visR);
      }
      orbit.visible = showOrbit;
      orbit.position.copy(sun);
      ({ au, activity } = cometFrame(time, radial, trailing));
      head.position.copy(sun).addScaledVector(radial, distScene(au));
      nucleus.rotation.y = time / (11.083 * 3600000) * Math.PI * 2;
      extent = (linear ? 6 : 9) * activity;
      for (const t of [ion, dust]) {
        t.mesh.visible = activity > 0.045;
        t.uniforms.extent.value = extent;
        t.uniforms.strength.value = activity;
      }
    },
    draw(camera: PerspectiveCamera) {
      nucleus.material.color.setHex(0x756d64).multiplyScalar(exposure.value ? solarIrradiance(au) : 1);
      // A screen-size floor keeps the head findable, like the planet markers.
      const d = camera.position.distanceTo(head.position);
      // A thin foreground veil over the sunlit nucleus, fading on approach.
      coma.position.subVectors(camera.position, head.position).setLength(nucleus.scale.x * 1.1);
      coma.scale.setScalar(Math.max(0.16 * extent, d * 0.019));
      coma.material.opacity = (0.55 + 0.45 * activity) * Math.min(1, Math.max(0, d / (16 * nucleus.scale.x) - 0.25));
    },
  };
}

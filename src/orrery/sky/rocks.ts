import {
  Color, IcosahedronGeometry, InstancedMesh, MeshLambertMaterial, Object3D, Vector3,
  type Group, type PerspectiveCamera,
} from 'three';
import { Group as PopulationGroup, mulberry32, positionAt, type Population } from '../../physics/belt';
import { julianDate } from '../../physics/time';
import { CAMERA_GLSL, solarIrradiance, type Exposure } from '../real-light';
import { distScene, isTrueScale, trueRadius } from '../scale';

/** Radial deformation is continuous across the duplicated vertices at facet edges. */
export function rockGeometry(detail: number, seed: number) {
  const geo = new IcosahedronGeometry(1, detail);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const r = 0.93 + 0.14 * Math.sin(4 * x + seed) * Math.cos(3 * z - y) + 0.08 * Math.sin(7 * y + 5 * z + seed);
    p.setXYZ(i, r * x, 0.73 * r * y, 0.85 * r * z);
  }
  geo.computeVertexNormals();
  return geo;
}

// The large end of the existing synthetic main belt. Resolve only nearby bodies.
export const ROCK_SIZE = 2.4;
export const ROCK_RADIUS = 0.055;
export const ROCK_KM = 65;
export const RESOLVE_PX = 4;

// Each instance receives its own solar flux through its tint. Apply the
// same camera response as the unresolved belt after diffuse shading.
export function rockMaterial(exposure: Exposure) {
  const mat = new MeshLambertMaterial({ flatShading: true });
  mat.onBeforeCompile = shader => {
    shader.uniforms.uExposure = exposure;
    shader.fragmentShader = CAMERA_GLSL + shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      'if (uExposure > 0.0) outgoingLight = expose(outgoingLight);\n#include <opaque_fragment>');
  };
  return mat;
}

export function createRocks(parent: Group, pop: Population, tints: Float32Array, exposure: Exposure) {
  const rng = mulberry32(329);
  const indices: number[] = [];
  for (let i = 0; i < pop.count; i++) {
    if (pop.group[i] === PopulationGroup.Main && pop.size[i] >= ROCK_SIZE) indices.push(i);
  }
  const mat = rockMaterial(exposure), tint = new Color();
  const batches = Array.from({ length: 4 }, (_, k) => {
    const mesh = new InstancedMesh(rockGeometry(1, 3 * k), mat, Math.ceil(indices.length / 4));
    mesh.frustumCulled = false;
    parent.add(mesh);
    return mesh;
  });
  const rocks = indices.map((i, k) => ({
    i, mesh: batches[k % batches.length], tint: new Color().fromArray(tints, 3 * i).multiplyScalar(0.68),
    tilt: rng() * Math.PI, phase: rng() * 2 * Math.PI, rate: 2 * Math.PI * 24 / (4 + 15 * rng()),
    shape: 0.75 + rng() * 0.5,
  }));
  const obj = new Object3D(), local = new Vector3();
  return (camera: PerspectiveCamera, time: number, sun: Vector3, height: number) => {
    const days = julianDate(time) - 2451545;
    const pxPerRad = height * camera.projectionMatrix.elements[5] / 2;
    const radius = isTrueScale() ? trueRadius(ROCK_KM) : ROCK_RADIUS;
    local.subVectors(camera.position, sun);
    for (const m of batches) {
      m.count = 0;
      m.position.copy(sun);
    }
    for (const rock of rocks) {
      const { i, mesh } = rock;
      const [x, y, z] = positionAt(pop, i, days);
      const p = obj.position.set(x, z, -y);
      const au = p.length();
      p.setLength(distScene(au));
      const r = radius * pop.size[i];
      if (p.distanceTo(local) * RESOLVE_PX > 2 * r * pxPerRad) continue;
      obj.rotation.set(rock.tilt, rock.phase + rock.rate * days, 0);
      obj.scale.set(r, r * rock.shape, r);
      obj.updateMatrix();
      mesh.setMatrixAt(mesh.count, obj.matrix);
      mesh.setColorAt(mesh.count++, exposure.value ? tint.copy(rock.tint).multiplyScalar(solarIrradiance(au)) : rock.tint);
    }
    for (const m of batches) {
      m.visible = m.count > 0;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  };
}

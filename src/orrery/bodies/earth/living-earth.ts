import {
  Mesh, SphereGeometry, Vector3, type MeshLambertMaterial, type MeshPhongMaterial, type MeshStandardMaterial,
} from 'three';
import type { BodyLight } from '../../real-light';
import { visuals } from '../../visuals';
import type { EclipseUniforms } from '../eclipse';
import { AIR_RADIUS, earthAtmosphere } from './atmosphere';
import { CLOUD_COLOR, CLOUD_RADIUS, CLOUD_SHADOW, SEASONS, STORMS, WEATHER, setWeatherTime, weatherClock } from './weather';

type Globe = Mesh<SphereGeometry, MeshPhongMaterial | MeshStandardMaterial>;

export function setupLivingEarth(
  mesh: Globe, clouds: Mesh<SphereGeometry, MeshLambertMaterial>, shell: Mesh,
  sun: { value: Vector3 }, eclipse: EclipseUniforms, light: BodyLight,
) {
  const original = mesh.material, sphere = mesh.geometry;
  let layers: ReturnType<typeof createLayers> | undefined;
  let active = false;

  function createLayers() {
    const clock = weatherClock();
    const uLocalSun = { value: new Vector3() };
    const uniforms = { ...clock, uLocalSun, uClouds: { value: clouds.material.map } };
    const geometry = new SphereGeometry(1, 192, 96);
    const ground = original.clone();
    const weather = new Mesh(geometry, clouds.material.clone());
    weather.scale.setScalar(CLOUD_RADIUS);
    const air = new Mesh(geometry, earthAtmosphere(uLocalSun, clock.uAurora, eclipse, light));
    air.scale.setScalar(AIR_RADIUS);
    air.renderOrder = 1;
    weather.raycast = air.raycast = () => {};

    // Three doesn't copy onBeforeCompile on clone. Chain the original patches
    // so both layers retain the live eclipse, city lights and ocean highlights.
    function patch(base: MeshLambertMaterial | Globe['material'], variant: typeof base, cloud: boolean) {
      variant.customProgramCacheKey = () => base.customProgramCacheKey() + ':livingEarth';
      variant.onBeforeCompile = (shader, renderer) => {
        base.onBeforeCompile(shader, renderer);
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = 'varying vec3 vLocal;\n' + shader.vertexShader.replace(
          '#include <begin_vertex>', '#include <begin_vertex>\nvLocal = position;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\n' + WEATHER)
          .replace('#include <aomap_fragment>', (cloud ? STORMS : CLOUD_SHADOW) + '\n#include <aomap_fragment>');
        shader.fragmentShader = cloud
          ? shader.fragmentShader.replace('#include <map_fragment>', CLOUD_COLOR)
          : shader.fragmentShader.replace('#include <specularmap_fragment>', '#include <specularmap_fragment>' + SEASONS);
      };
    }
    patch(original, ground, false);
    patch(clouds.material, weather.material, true);

    function update(days: number) {
      // Blue Marble is replaced asynchronously once the marker has been drawn.
      ground.map = original.map;
      // Undo the planet translation, tilt, spin and flattening for both cloud rays and air.
      mesh.worldToLocal(uLocalSun.value.copy(sun.value));
      // Match the parallel sunlight used by Real light at either display scale.
      if (light.uExposure.value > 0) uLocalSun.value.setLength(23500);
      setWeatherTime(clock, days);
    }
    return { geometry, ground, weather, air, update };
  }

  return (days: number) => {
    const enabled = visuals.get().livingEarth;
    if (enabled !== active) {
      layers ??= createLayers();
      mesh.geometry = enabled ? layers.geometry : sphere;
      mesh.material = enabled ? layers.ground : original;
      if (enabled) mesh.add(layers.weather, layers.air);
      else mesh.remove(layers.weather, layers.air);
      clouds.visible = shell.visible = !enabled;
      active = enabled;
    }
    if (active) layers!.update(days);
  };
}

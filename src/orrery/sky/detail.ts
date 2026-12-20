import { Group, type PerspectiveCamera, type Scene, type Vector3 } from 'three';
import type { RigBody } from '../../shared/camera';
import type { Exposure } from '../real-light';
import { actions, selected, sim, toggles } from '../state';
import { visuals } from '../visuals';
import { createComet } from './comet';
import { createDeepSky } from './deep';
import { ENCKE } from './encke';
import { createMeteors } from './meteors';

export function createSkyDetail(scene: Scene, bodies: RigBody[], sun: Vector3, exposure: Exposure) {
  const group = new Group();
  scene.add(group);
  const comet = createComet(group, exposure);
  const deep = createDeepSky(group);
  const meteors = createMeteors(group);
  const earth = bodies.find(b => b.name === 'Earth')!;
  const enabled = () => visuals.get().skyDetail;
  const update = (time: number) => {
    if (enabled()) comet.update(time, sun, toggles.get().orbits);
  };
  visuals.subscribe(() => {
    group.visible = enabled();
    const index = bodies.indexOf(comet.body);
    if (group.visible && index < 0) {
      update(sim.get().time);
      bodies.push(comet.body);
    } else if (!group.visible && index >= 0) {
      if (selected.get() === ENCKE) actions.release();
      bodies.splice(index, 1);
    }
  });

  return {
    comet, update,
    label: { ...comet.body, enabled },
    draw(camera: PerspectiveCamera, dt: number, speed: number) {
      if (!group.visible) return;
      comet.draw(camera);
      deep(camera, sun);
      meteors(camera, earth.position, earth.radius(), sun, dt, speed);
    },
  };
}

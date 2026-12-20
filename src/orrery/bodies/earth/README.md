# Living Earth

The optional `livingEarth` visual uses only the existing Earth maps. Its layers
are created on first use. Turning it off restores the original geometry,
materials and moving cloud layer. All enhanced effects follow the simulation
clock or the simulated Sun position, so pausing freezes them and seeking
back to a date restores them.

- **Air.** Twelve samples along the camera ray approximate single scattering
  through exponential molecular and aerosol layers. Rayleigh and
  Henyey–Greenstein phase functions set the angular response. The Sun's
  slant column is estimated from altitude and elevation. The molecular
  scale height is enlarged to about 13 km so the blue edge resolves from
  orbit. Amber twilight, extinction and display exposure are tuned for the
  existing imagery. There is no multiple scattering or refraction.
- **Clouds.** Two drifting samples of the same cloud map deform with latitude.
  The ground shader traces toward the Sun to sample that field on a matching
  shell about 25 km up. The exaggerated height makes shadows easier to see.
  The existing solar eclipse calculation still shades both layers. The air
  uses one eclipse sample per view ray.
- **Night.** A tilted dipole places animated green and pink auroral bands
  about 120 km up. Brief seeded flashes light dense low-latitude clouds on
  the dark side. Accelerated playback can skip individual flashes.
- **Seasons.** Solar declination controls opposite seasonal changes across
  the equator. The specular map masks oceans. Colour and latitude estimate
  vegetation and snow, including a summer thaw over the northern winter
  mosaic. The Tashkent marker is excluded from this grading.

The weather, auroras and seasonal colours are illustrative. They do not
use historical observations, space-weather forecasts or network services.

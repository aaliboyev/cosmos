# Orrery sky detail

The orrery alone reads `visuals.skyDetail`. All coordinates and artwork are bundled or procedural. The shared star catalog and ESO panorama stay in place.

## Where to look

- Choose **Events → Encke at perihelion** or click **2P/Encke**. Try one day per second, then reverse. The event jumps to 22 October 2023. Orbits and Labels control the comet too.
- From near Earth, look toward the Sun along the ecliptic for the warm wedge of zodiacal light. Use free flight and Constellations to find Andromeda (M31) or Orion’s sword (M42).
- Fly into the main belt between Mars and Jupiter in compressed mode. Large points resolve into tumbling, faceted rocks up close. The Belts control hides both.
- Set the date to 12–13 August or 14 December, focus Earth, and press Play at real time. Watch the limb and night side for a few seconds. Orbit around Earth if the radiant is on the far side.

## Data and limits

- [JPL Small-Body Database, 2P/Encke](https://ssd-api.jpl.nasa.gov/sbdb.api?sstr=2P&full-prec=true&phys-par=true), orbit K273/39, epoch JD 2460742.5 TDB. The effective diameter is 4.8 km and the reported rotation period of 11.083 h is uncertain. The fixed J2000 osculating ellipse omits perturbations and outgassing. The example event uses the solution’s perihelion time rounded to a UTC minute. The propagator treats UTC as TDB, a difference of about a minute for this passage. Use it to explore geometry, especially near the fitted epoch. It cannot predict distant returns accurately.
- [NASA comet facts](https://science.nasa.gov/solar-system/comets/facts/) describe the ion and dust tails. A straight anti-solar ray and a curved fan lagging along the orbit illustrate the difference. The nucleus shape, activity with distance, tail lengths, colors, coma and minimum marker size are artistic, even at true scale. The zodiacal glow approximates sunlight scattered by interplanetary dust with an angular profile around the ecliptic and the direction to the Sun.
- The largest few percent of the synthetic main belt use their existing Kepler elements and tints. Their shapes, four-to-nineteen-hour spins and nominal radii are illustrative. True scale converts the assigned radii from km. The meshes replace points above a projected four-pixel diameter.
- J2000 centers come from [OpenNGC](https://github.com/mattiaverga/OpenNGC) for NGC 224, 598, 1976, 6523, 3372 and 7000 and [SIMBAD](https://simbad.cds.unistra.fr/simbad/) for the Magellanic Clouds. The shared equatorial rotation aligns them with the Yale stars. Shapes, color, contrast and angular extent are illustrative, with extended wings for legibility.
- The [International Meteor Organization 2027 calendar](https://www.imo.net/files/data/calendar/cal2027.pdf) supplies seven peak solar longitudes and J2000 radiants. The approximate annual windows omit radiant drift and outbursts. Grazing paths descend from roughly 130 to 80 km in Earth radii. Brightness, width and cadence favor visibility. Playback follows the direction and pause state of the clock at a fixed animation rate so that accelerated time remains readable.

# Moon surface imagery

Cosmos uses local 2:1 simple cylindrical (equirectangular) WebPs. North is
up, longitude increases eastward to the right, and the parent faces the map
center (0°). The Uranian moons and Triton use IAU north. Charon uses the
New Horizons positive spin pole. Orientation follows the simulated orbit
with exact synchronous pointing, without libration or pole precession.

The USGS links below identify the source products. We used their 1024 px
sample images and checked the projection and origin against the map labels.
The Europa, Ganymede, Callisto and Titan samples were rolled by half a turn
to center 0°. The other maps already center 0°, including the JPL and NASA
files linked directly below. Titan's latitude strip goes at its measured
latitudes. Black coverage gaps fade to a constant tone for each body.
An unsurveyed hemisphere can look almost plain, particularly on Miranda.

Display processing includes resampling to 640–1024 px wide, adjusting
contrast and color balance, tinting grayscale images, and WebP compression.
Color and brightness are illustrative. The mosaics retain differences in
lighting, resolution, seams and some shadows from the source exposures.
They supply surface color only. The little fan over Enceladus's south pole
illustrates [Cassini's observed plumes](https://science.nasa.gov/saturn/moons/enceladus/facts/).
Its shape and brightness are illustrative and do not locate individual jets.

## Galileo and Voyager

NASA/JPL-Caltech and USGS Astrogeology Science Center. The USGS products
list no use constraints. Io, Ganymede and Callisto are marked public domain.

| Source | Coverage and processing |
| --- | --- |
| [Io](https://astrogeology.usgs.gov/search/map/io_galileo_ssi_voyager_color_merged_global_mosaic_1km) | USGS and NASA PDS, Becker and Geissler. Merged color with Voyager detail on the Jupiter-facing side and interpolated poles in the original. The volcanic deposits, including Pele’s red ring, come from the mosaic. |
| [Europa](https://astrogeology.usgs.gov/search/map/europa_voyager_galileo_ssi_global_mosaic_500m) | T. Becker, B. Archinal, T. Colvin, M. Davies, A. Gitlin, R. Kirk and L. Weller. Monochrome with warm display tint. No coverage south of 83° S and coarse northern coverage. |
| [Ganymede](https://astrogeology.usgs.gov/search/map/ganymede_voyager_galileo_ssi_color_global_mosaic_1_4km) | Color mosaic with mixed resolution and polar gaps. |
| [Callisto](https://astrogeology.usgs.gov/search/map/callisto_galileo_voyager_global_mosaic_1km) | Monochrome, including low-resolution gap fills in the source and missing polar areas. |

## Cassini and Voyager

NASA/JPL-Caltech, Cassini Imaging Team, Space Science Institute and USGS
Astrogeology. The USGS records request author attribution. Keep these
credits with the images.

| Source | Coverage and processing |
| --- | --- |
| [Enceladus](https://astrogeology.usgs.gov/search/map/enceladus_cassini_global_mosaic_110m) | Cassini Team/JPL/SSI. Monochrome through the 2009 encounters, including south polar fractures. |
| [Titan](https://astrogeology.usgs.gov/search/map/titan_cassini_iss_near_global_mosaic_450m) | USGS Astrogeology, Cassini ISS. Near-infrared surface brightness from 65° S to 45° N, with gaps. Shown faintly through orange haze for context. Visible light would show much less terrain. |
| [Dione](https://astrogeology.usgs.gov/search/map/dione_cassini_voyager_global_mosaic_154m) and [Iapetus](https://astrogeology.usgs.gov/search/map/iapetus_cassini_voyager_global_mosaic_803m) | NASA/JPL/SSI and Cassini Team. Voyager fills Cassini gaps, including the poles of Iapetus. |
| [Tethys](https://astrogeology.usgs.gov/search/map/tethys_cassini_global_mosaic_293m) and [Rhea](https://astrogeology.usgs.gov/search/map/rhea_cassini_voyager_global_mosaic_417m) | T. Roatsch, E. Kersten, A. Hoffmeister and M. Wählisch, NASA/JPL/SSI. Cassini flyby mosaics with Voyager coverage of Rhea's north polar gaps. |

## Voyager and New Horizons

- [Triton](https://astrogeology.usgs.gov/search/map/triton_voyager_2_global_color_mosaic_600m)
  (PIA18668), NASA/JPL-Caltech, Paul Schenk, Lunar and Planetary Institute.
  USGS requests author attribution. Voyager 2 synthetic color from orange,
  violet and UV filters. Much of the north was unseen. The source repaired
  map grid lines using neighboring pixels.
- [JPL Solar System Simulator](https://maps.jpl.nasa.gov/tmaps/) Voyager
  mosaics by USGS, courtesy NASA/JPL-Caltech/USGS, Tammy Becker.
  [Mimas](https://maps.jpl.nasa.gov/tmaps/pix/sat1vuu2.jpg) includes flat
  gray gaps. Voyager 2 saw mainly the southern hemispheres of
  [Miranda](https://maps.jpl.nasa.gov/tmaps/pix/ura5vuu2.tif),
  [Ariel](https://maps.jpl.nasa.gov/tmaps/pix/ura1vuu2.tif),
  [Umbriel](https://maps.jpl.nasa.gov/tmaps/pix/ura2vuu2.tif),
  [Titania](https://maps.jpl.nasa.gov/tmaps/pix/ura3vuu2.tif) and
  [Oberon](https://maps.jpl.nasa.gov/tmaps/pix/ura4vuu2.tif).
- [Charon, PIA19866](https://images-assets.nasa.gov/image/PIA19866/PIA19866~orig.jpg),
  NASA/Johns Hopkins University Applied Physics Laboratory/Southwest
  Research Institute. The July 2015 New Horizons mosaic shows the Pluto-facing
  side best. The far side is coarse and the south is missing.

These images retain their source terms, separate from the MIT code.
[JPL image use policy](https://www.jpl.nasa.gov/jpl-image-use-policy/) and
[NASA media guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/)
apply to mission imagery. Retain the credits above. No endorsement is implied.

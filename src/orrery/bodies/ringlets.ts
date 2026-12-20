/* Fine structure is illustrative. A train of spiral density waves tightens and
   damps away from each resonance. Filter each frequency independently so
   turning edge-on does not turn closely spaced grooves into moiré. */
export const ringlets = /* glsl */`
  float groove(float phase, float footprint) {
    return sin(phase) * (1.0 - smoothstep(1.0, 3.1, footprint));
  }
  float wave(float offset, float width, float pixel, float phase) {
    float t = clamp(offset / width, 0.0, 1.0);
    float envelope = smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(0.24, 1.0, t));
    return envelope * groove(phase + t * (38.0 + 172.0 * t), pixel * (38.0 + 344.0 * t) / width);
  }
  float structure(float r, vec2 xz, vec2 spin) {
    // Two arms, with a representative 2:1 pattern speed. The integer
    // mode keeps the phase continuous across the longitude seam.
    float phase = 2.0 * atan(-xz.y, xz.x) - atan(spin.y, spin.x);
    float pixel = fwidth(r);
    float x = r - 100000.0;
    float fine = 0.12 * groove(0.071*x + 1.7*sin(0.017*x), 0.10*pixel)
               + 0.10 * groove(0.21*x + 2.1*sin(0.039*x), 0.29*pixel)
               + 0.07 * groove(0.57*x + 3.0*sin(0.074*x), 0.80*pixel)
               + 0.05 * groove(1.83*x + 1.6*sin(0.38*x), 2.45*pixel);
    float waves = wave(r - 89000.0, 1350.0, pixel, phase) + wave(r - 96200.0, 2600.0, pixel, phase)
                + wave(r - 101300.0, 1800.0, pixel, phase) + wave(r - 115000.0, 2200.0, pixel, phase)
                + wave(r - 123000.0, 2050.0, pixel, phase) + wave(r - 125250.0, 1600.0, pixel, phase)
                + wave(r - 130700.0, 2300.0, pixel, phase) + wave(r - 134250.0, 1420.0, pixel, phase);
    return fine + 0.38 * waves;
  }
`;

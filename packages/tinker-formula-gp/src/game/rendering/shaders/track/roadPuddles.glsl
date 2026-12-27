float roadPuddleHash(vec2 cell) {
  vec3 p = fract(vec3(cell.xyx) * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float roadPuddleNoise(vec2 p) {
  vec2 cell = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(roadPuddleHash(cell), roadPuddleHash(cell + vec2(1.0, 0.0)), f.x),
    mix(
      roadPuddleHash(cell + vec2(0.0, 1.0)),
      roadPuddleHash(cell + vec2(1.0)),
      f.x
    ),
    f.y
  );
}

float roadPuddleCoverage(vec2 metres) {
  // Continuous fields let pools merge over cell boundaries. A second, angled
  // scale breaks up the long drainage bands into irregular lobes.
  vec2 drainage = vec2(metres.x * 0.32 + metres.y * 0.024, metres.y * 0.061);
  float basin = roadPuddleNoise(drainage + vec2(41.0, 17.0));
  if (basin < 0.46) return 0.0;

  vec2 pockets = vec2(
    metres.x * 0.73 - metres.y * 0.087,
    metres.x * 0.14 + metres.y * 0.19
  );
  float shape = basin * 0.7 + roadPuddleNoise(pockets + vec2(12.7, 73.4)) * 0.3;
  if (shape < 0.6) return 0.0;

  float rim = roadPuddleNoise(metres * vec2(1.25, 0.63) + 22.4) - 0.5;
  return smoothstep(0.68, 0.8, shape + rim * 0.14);
}

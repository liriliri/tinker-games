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
  if (basin < 0.30) return 0.0;

  vec2 pockets = vec2(
    metres.x * 0.73 - metres.y * 0.087,
    metres.x * 0.14 + metres.y * 0.19
  );
  float shape = basin * 0.7 + roadPuddleNoise(pockets + vec2(12.7, 73.4)) * 0.3;
  if (shape < 0.47) return 0.0;

  float rim = roadPuddleNoise(metres * vec2(1.25, 0.63) + 22.4) - 0.5;
  return smoothstep(0.54, 0.77, shape + rim * 0.12);
}

// World-space slope and a short-lived impact glint. Both crests die before
// reaching the cell boundary, so no neighbour lookups are needed.
vec3 roadDrop(vec2 p, float time) {
  vec2 cell = floor(p);
  float seed = roadPuddleHash(cell);
  float cycle = time * (1.45 + 0.65 * seed) + seed * 17.0;
  float age = fract(cycle);
  vec2 key = cell + mod(floor(cycle), 127.0) * 3.71;
  vec2 center = 0.31 + 0.38 * vec2(roadPuddleHash(key), roadPuddleHash(key + 9.7));
  vec2 d = fract(p) - center;
  float r = length(d);
  if (r > 0.31) return vec3(0.0);
  float x = (r - 0.26 * age) / (0.021 + 0.02 * age);
  float front = exp(-x*x);
  float trail = exp(-(x+2.1)*(x+2.1));
  float fade = (1.0 - smoothstep(0.28, 1.0, age)) * (1.0 - smoothstep(0.26, 0.31, r));
  float slope = (x * front - 0.5 * (x+2.1) * trail) * fade;
  float flash = (1.0 - smoothstep(0.0, 0.07, r)) * (1.0 - smoothstep(0.0, 0.16, age));
  return vec3(d / max(r, 0.001) * slope * 0.065, 0.115 * flash + 0.047 * front * fade);
}

vec3 roadRain(vec2 world, float time, float distanceToEye) {
  float fade = 1.0 - smoothstep(5.0, 21.0, distanceToEye);
  if (fade <= 0.0) return vec3(0.0);
  vec3 drop = roadDrop(world * 1.55, time);
  if (distanceToEye < 12.0)
    drop += roadDrop(world * 2.35 + 13.2, time + 0.37) * (0.65 * (1.0 - smoothstep(4.0, 12.0, distanceToEye)));
  return drop * fade;
}

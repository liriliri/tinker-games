uniform float uTime;
uniform int uOctaves;
uniform float uShore;
uniform float uQuayHalf;
uniform float uCornerR;
varying vec3 vWorld;
varying float vShoreDist;
/**
 * Wave normal, sampled per vertex and interpolated across the quad.
 */
varying vec3 vWaveNormal;
/**
 * Slow colour banding of the swell — also sampled per vertex.
 */
varying float vBand;

/*__WAVE_GLSL__*/

float edgeWarp(vec2 p) {
  return sin(p.x * 0.62 + p.y * 0.41) * 0.38 +
  sin(p.x * 1.28 - p.y * 0.92) * 0.24 +
  sin(p.x * 2.15 + p.y * 1.65) * 0.14 +
  sin(p.x * 3.4 - p.y * 2.8) * 0.08;
}

float islandDist(vec2 p) {
  vec2 a = abs(p);
  float r = min(uCornerR, uQuayHalf * 0.45);
  float inner = uQuayHalf - r;
  float d;
  if (a.x > inner && a.y > inner) {
    d = inner + length(a - vec2(inner));
  } else {
    d = max(a.x, a.y);
  }
  // Irregular shoreline — wobble the contour without breaking the quad.
  return d - edgeWarp(p);
}

void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  // Match TS islandDist() — filleted quad with irregular edge.
  float d = islandDist(world.xz);
  vShoreDist = d - uShore;
  // Calm waves far onto the beach so displacement doesn't cliff at the join.
  float open = smoothstep(-0.8, 3.2, vShoreDist);
  // The wave normal is sampled per vertex and interpolated. Evaluating
  // the three height samples per pixel made the sea the single most
  // expensive thing on screen; the swell it produces is smooth enough to
  // interpolate across a quad without reading differently.
  vec4 wave = waveSample(world.xz, uOctaves);
  world.y += wave.x * open;
  vWaveNormal = wave.yzw;
  vBand =
    sea_octave(world.xz * 1.1 + uTime * 0.4, 2.3) *
    mix(0.55, 1.0, sea_octave(world.zx * 1.5 - uTime * 0.32, 2.0));
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}

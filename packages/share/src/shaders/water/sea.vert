uniform float uTime;
uniform sampler2D uDetail;

uniform float uShore;
uniform float uQuayHalf;
uniform float uCornerR;
varying vec3 vWorld;
varying float vShoreDist;
varying vec2 vSlope;
varying float vDepth;
#ifdef HAS_BED
attribute float bedHeight;
#endif

void swell(vec2 p, vec2 k, float speed, float amplitude, inout vec3 offset) {
  float phase = dot(k, p) - speed * uTime;
  float horizontal = cos(phase) * amplitude;
  offset.xz += normalize(k) * horizontal * 0.64;
  offset.y += sin(phase) * amplitude;
  vSlope += k * horizontal;
}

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
  float open = smoothstep(-0.55, 3.1, vShoreDist);
  vec3 offset = vec3(0.0);
  vSlope = vec2(0.0);
  // Drift two independent patches of energy through the shorter waves.
  // Filter the existing foam mask to keep individual bubbles out of the mesh.
  vec2 p = world.xz;
  float wind = textureLod(
    uDetail,
    p * 0.014 - uTime * vec2(0.004, 0.006),
    4.0
  ).a;
  float crosswind = textureLod(
    uDetail,
    p.yx * 0.019 + uTime * vec2(-0.007, 0.003),
    4.0
  ).a;
  float primary = 0.56 + 0.74 * smoothstep(0.31, 0.69, wind);
  float secondary = 0.56 + 0.74 * smoothstep(0.31, 0.69, crosswind);
  // Offset the two wave trains independently to break up parallel rows.
  vec2 drift = (vec2(wind, crosswind) - 0.5) * 1.35;
  swell(p + drift, vec2(0.84, 1.86), 1.93, 0.115 * primary, offset);
  swell(p - drift.yx, vec2(1.98, 1.37), 2.12, 0.069 * primary, offset);
  swell(p + drift.yx, vec2(-1.79, 1.09), 1.84, 0.082 * secondary, offset);
  swell(p - drift, vec2(-0.64, 3.18), 2.53, 0.045 * secondary, offset);
  swell(p, vec2(3.57, -1.08), 2.76, 0.026, offset);
  world.xyz += offset * open;
  vSlope *= open;
  #ifdef HAS_BED
  vDepth = world.y - bedHeight;
  #else
  vDepth = clamp(vShoreDist * 0.22, 0.0, 0.45) + world.y;
  #endif
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}

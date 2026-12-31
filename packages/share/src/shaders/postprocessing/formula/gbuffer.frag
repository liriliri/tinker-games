layout(location = 0) out vec4 gNormal;
layout(location = 1) out vec4 gVelocity;

varying vec3 vViewNormal;
varying vec4 vCurrClip;
varying vec4 vPrevClip;
varying vec2 vMaskUv;

#ifdef USE_MASK
uniform sampler2D tMask;
uniform float uAlphaTest;
#endif

#ifdef REFLECTIVE_ROAD
uniform bool uWetRoad;
uniform float uRainTime;
varying vec3 vRoadWorld;
/*__ROAD_PUDDLES_GLSL__*/
#endif

#ifdef WET_RUNOFF
varying vec3 vRunoff;
#endif

#if defined(WET_RUNOFF) || defined(WET_GRASS)
// Shallow depressions shared across the stone/turf seam. Smaller features
// break the water into patches where grass or loose stones protrude.
float groundPool(vec3 normal) {
  vec3 worldNormal = transpose(mat3(viewMatrix)) * normal;
  float grade = length(worldNormal.xz);
  float retention = 1.0 - smoothstep(0.052, 0.14, grade);
  if (retention <= 0.0 || worldNormal.y < 0.0) return 0.0;
  #ifdef WET_RUNOFF
  float sandEdge = (vRunoff.x + vRunoff.y) * (0.43 + (1.0 - vRunoff.z) * 1.28);
  float sand = smoothstep(-0.35, 0.35, vRunoff.x - sandEdge);
  float porous = max(sand, 1.0 - smoothstep(0.0, 0.42, vRunoff.y));
  #else
  float porous = 1.0;
  #endif
  vec2 p = vRoadWorld.xz;
  float basin = roadPuddleNoise(p * 0.72 + 18.7);
  if (basin < 0.43) return 0.0;
  float relief = basin * 0.64 + roadPuddleNoise(p * 1.42 + 7.2) * 0.36;
  float threshold = mix(0.595, 0.65, porous);
  float rim = roadPuddleNoise(p * 6.4) - 0.5;
  float water = smoothstep(threshold, threshold + 0.13, relief + rim * 0.14);
  return retention * water * mix(1.0, 0.72, porous);
}
#endif

void main() {
  #ifdef USE_MASK
  if (texture(tMask, vMaskUv).a < uAlphaTest) discard;
  #endif
  vec3 n = normalize(vViewNormal);
  #ifndef SHORT_GRASS
  if (!gl_FrontFacing) n = -n;
  #endif
  #ifdef REFLECTIVE_ROAD
  #if defined(WET_RUNOFF) || defined(WET_GRASS)
  float puddle = uWetRoad ? groundPool(n) : 0.0;
  #else
  float puddle = uWetRoad ? roadPuddleCoverage(vMaskUv * 4.0) : 0.0;
  #endif
  // Subpixel crests at grazing angles cannot be resolved by the mirror.
  float footprint = max(length(dFdx(vRoadWorld)), length(dFdy(vRoadWorld)));
  float detail = 1.0 - smoothstep(0.014, 0.068, footprint);
  if (puddle > 0.035 && detail > 0.0) {
    vec2 slope = roadRain(
      vRoadWorld.xz,
      uRainTime,
      distance(cameraPosition, vRoadWorld)
    ).xy;
    n = normalize(
      n + mat3(viewMatrix) * vec3(slope.x, 0.0, slope.y) * puddle * detail
    );
  }
  // Alpha bands: ordinary geometry 0.5, porous ground up to 0.71,
  // asphalt 0.75–1.0 (including the continuous wet film).
  #if defined(WET_RUNOFF) || defined(WET_GRASS)
  gNormal = vec4(n * 0.5 + 0.5, 0.5 + puddle * 0.21);
  #else
  gNormal = vec4(n * 0.5 + 0.5, 0.75 + puddle * 0.25);
  #endif
  #else
  gNormal = vec4(n * 0.5 + 0.5, 0.5);
  #endif

  vec2 curr = vCurrClip.xy / max(vCurrClip.w, 1e-6);
  vec2 prev = vPrevClip.xy / max(vPrevClip.w, 1e-6);
  gVelocity = vec4((curr - prev) * 0.5, 0.0, 1.0);
}

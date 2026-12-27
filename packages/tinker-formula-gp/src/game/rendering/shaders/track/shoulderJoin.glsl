float shoulderHash(float cell) {
  return fract(sin(cell * 19.19 + 32.7) * 4831.27);
}

float shoulderVariation(float along) {
  float cell = floor(along);
  float f = fract(along);
  return mix(
    shoulderHash(cell),
    shoulderHash(cell + 1.0),
    f * f * (3.0 - 2.0 * f)
  );
}

// Surface height breaks up only the transition. Preserve unpainted areas.
float heightCoverage(float coverage, float layerHeight, float baseHeight) {
  float weight = clamp(coverage, 0.0, 1.0);
  float offset = (layerHeight - baseHeight) * 1.44 * weight * (1.0 - weight);
  return smoothstep(0.3, 0.7, weight + offset);
}

vec4 shoulderJoin(vec2 metres, float edgeDistance) {
  float broken =
    0.68 * shoulderVariation(metres.y * 0.54) +
    0.32 * shoulderVariation(metres.y * 2.36 + metres.x * 0.13);
  vec2 grainUv = metres * 32.0;
  vec2 cell = floor(grainUv);
  float grainHeight = shoulderHash(cell.x + cell.y * 131.0);
  float footprint = 1.0 - smoothstep(0.45, 1.6, length(fwidth(grainUv)));
  grainHeight = mix(0.5, grainHeight, footprint);
  float width = mix(0.02, 0.055, broken);
  float coverage = 1.0 - smoothstep(0.004, width, edgeDistance);
  float exposed = heightCoverage(coverage, grainHeight, 0.52);
  vec3 tint =
    vec3(0.064, 0.06, 0.053) * (0.72 + broken * 0.39 + grainHeight * 0.24);
  return vec4(tint, exposed);
}

vec4 grassFringe(vec2 metres, float vergeDistance, vec4 gravel, vec3 grass) {
  float patchWidth = shoulderVariation(metres.y * 0.31 + 32.0);
  float clumps = shoulderVariation(metres.y * 2.45 + metres.x * 1.8 + 5.0);
  float signedEdge =
    vergeDistance + (patchWidth - 0.5) * 0.045 + (clumps - 0.5) * 0.025;
  float turfHeight = clamp(dot(grass, vec3(0.24, 0.65, 0.11)) * 3.5, 0.0, 1.0);
  float cover = smoothstep(-0.045, 0.045, signedEdge);
  float grassWeight = heightCoverage(cover, turfHeight, gravel.a);
  vec3 dirt = mix(
    vec3(0.071, 0.057, 0.039),
    gravel.rgb * vec3(0.63, 0.57, 0.47),
    smoothstep(0.42, 0.94, gravel.a)
  );
  return vec4(mix(dirt, grass, grassWeight), grassWeight);
}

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

// Use the same signed distance and texture coordinates on both meshes.
float fringeAmountAt(float distanceM) {
  return 1.0 - smoothstep(0.015, 0.11, distanceM);
}

vec4 grassFringe(vec2 metres, float vergeDistance, vec4 gravel, vec3 grass) {
  float patches = shoulderVariation(metres.y * 0.73 + 32.0);
  float clumps = shoulderVariation(metres.y * 6.2 + metres.x * 2.4);
  float edge = vergeDistance + (patches - 0.5) * 0.105
             + (clumps - 0.5) * 0.064 + (0.58 - gravel.a) * 0.09;
  float cover = smoothstep(-0.052, 0.052, edge);
  // Keep the aggregate visible between clumps without a continuous soil stripe.
  float luma = dot(gravel.rgb, vec3(0.21, 0.72, 0.07));
  vec3 stones = mix(vec3(luma), gravel.rgb, 0.25) * 0.25;
  vec3 turf = mix(vec3(0.043, 0.055, 0.033), grass, 0.48);
  return vec4(mix(stones, turf, cover), cover);
}

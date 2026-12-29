uniform highp sampler2D uVergeCoverage;
uniform bool uVergeCoverageEnabled;

// Interpolate the baked area fractions with a separable [1,2,1] tent.
// Pair adjacent weights so four bilinear reads cover the shifted footprint.
float vergeVisibility(vec2 center, vec2 f, vec2 size) {
  vec2 a = 3.0 - 2.0 * f;
  vec2 b = 1.0 + 2.0 * f;
  vec2 lo = (center - 1.0 + (2.0 - f) / a) / size;
  vec2 hi = (center + 1.0 + f / b) / size;
  vec2 w = b * 0.25;
  float covered = mix(
    mix(
      texture(uVergeCoverage, lo).r,
      texture(uVergeCoverage, vec2(hi.x, lo.y)).r,
      w.x
    ),
    mix(
      texture(uVergeCoverage, vec2(lo.x, hi.y)).r,
      texture(uVergeCoverage, hi).r,
      w.x
    ),
    w.y
  );
  return 1.0 - covered;
}

uniform sampler2D uCloudWeather;
uniform highp sampler3D uCloudNoise;

vec3 sampleCloudWeather(vec2 uv) {
  return textureLod(uCloudWeather, uv, 0.0).rgb;
}

float sampleCloudBody(vec3 uvw, float coverage, out float localHeight) {
  vec2 noise = textureLod(uCloudNoise, uvw, 0.0).rg;
  float detail = textureLod(
    uCloudNoise,
    uvw * 2.0 + vec3(0.31, 0.17, 0.51),
    0.0
  ).r;
  localHeight = mix(noise.r, detail, 0.23);
  float shape = localHeight + (noise.g - 0.4) * 0.14;
  float edge = 0.83 - coverage * 0.39;
  return smoothstep(edge, edge + 0.27, shape);
}

float erodeCloudBody(vec3 uvw, float density, float strength) {
  float erosion = textureLod(uCloudNoise, uvw, 0.0).g * strength;
  return clamp((density - erosion) / max(1.0 - erosion, 0.001), 0.0, 1.0);
}

float cloudLayerBody(vec3 q, float h, float coverageScale) {
  if (h <= 0.0 || h >= 1.0) return 0.0;
  vec3 weather = sampleCloudWeather(q.xz / 96000.0 + vec2(0.37, 0.59));
  float coverage = clamp(weather.r * coverageScale * 2.45, 0.0, 1.0);
  if (coverage < 0.03) return 0.0;
  float baseHeight = 0.04 + weather.b * 0.2;
  float y = (h - baseHeight) / (1.0 - baseHeight);
  if (y <= 0.0) return 0.0;
  vec3 shapeUV = vec3(q.x + h * 240.0, q.y * 1.25, q.z - h * 180.0) / 9400.0;
  float localHeight;
  float mass = sampleCloudBody(shapeUV, coverage, localHeight);
  float top = mix(0.43, 0.94, weather.g) + (localHeight - 0.5) * 0.38;
  float base = smoothstep(0.0, mix(0.2, 0.12, weather.g), y);
  float crown = 1.0 - smoothstep(top * 0.45, top, y);
  return base * crown * mass * smoothstep(0.03, 0.35, coverage);
}

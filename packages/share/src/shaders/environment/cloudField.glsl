uniform sampler2D uCloudWeather;
uniform highp sampler3D uCloudNoise;

vec3 sampleCloudWeather(vec2 uv) {
  return textureLod(uCloudWeather, uv, 0.0).rgb;
}

float sampleCloudBody(
  vec3 uvw,
  float coverage,
  float overcast,
  out float localHeight
) {
  vec2 noise = textureLod(uCloudNoise, uvw, 0.0).rg;
  float detail = textureLod(
    uCloudNoise,
    uvw * 2.0 + vec3(0.31, 0.17, 0.51),
    0.0
  ).r;
  localHeight = mix(noise.r, detail, 0.23);

  // Break up periodic Worley tiling at high coverage with a rotated macro octave.
  if (overcast > 0.001) {
    vec2 rotXZ = vec2(
      uvw.x * 0.7986 - uvw.z * 0.6018,
      uvw.x * 0.6018 + uvw.z * 0.7986
    );
    vec3 macroUV = vec3(rotXZ.x * 0.37, uvw.y * 0.65, rotXZ.y * 0.37) +
      vec3(0.43, 0.19, 0.71);
    vec2 macro = textureLod(uCloudNoise, macroUV, 0.0).rg;
    vec3 warpedUV = uvw + vec3(macro.g - 0.5, 0.0, macro.r - 0.5) * 0.22;
    float warped = textureLod(uCloudNoise, warpedUV, 0.0).r;
    float stratus = mix(macro.r, warped, 0.52);
    localHeight = mix(localHeight, mix(stratus, detail, 0.3), overcast * 0.58);
  }

  float shape = localHeight + (noise.g - 0.4) * mix(0.14, 0.13, overcast);
  // Keep the overcast threshold in the sweet spot so thin rifts show cloud shape
  // instead of turning into a solid black ceiling.
  float clearEdge = 0.83 - coverage * 0.39;
  float overcastEdge = mix(0.4, 0.28, clamp((overcast - 0.2) * 1.25, 0.0, 1.0));
  float edge = mix(clearEdge, overcastEdge, overcast);
  float feather = mix(0.27, 0.36, overcast);
#ifdef CLOUD_FINE_DETAIL
  float body = smoothstep(0.48, 0.72, noise.r);
  float weight = mix(body, 0.4, overcast);
  shape -= 0.13 * (1.0 - body) * (1.0 - overcast);
  // RG8 noise is bounded by one. Skip all three lookups if even the
  // strongest possible relief cannot cross the cloud threshold.
  const vec3 weights = vec3(0.32, 0.17, 0.1);
  const vec3 bias = vec3(0.64, 0.67, 0.67);
  if (shape + weight * dot(weights, 1.0 - bias) <= edge) return 0.0;

  // Modulate the volume before thresholding so billows change the silhouette.
  float billow = textureLod(uCloudNoise, uvw.zxy * 4.3, 0.0).r;
  float curl = textureLod(uCloudNoise, uvw.yzx * 10.7, 0.0).r;
  float wisps = textureLod(uCloudNoise, uvw * 24.7, 0.0).r;
  shape += weight * dot(weights, vec3(billow, curl, wisps) - bias);
  feather *= 0.46;
#endif
  return smoothstep(edge, edge + feather, shape);
}

float erodeCloudBody(vec3 uvw, float density, float strength) {
  float erosion = textureLod(uCloudNoise, uvw, 0.0).g * strength;
  return clamp((density - erosion) / max(1.0 - erosion, 0.001), 0.0, 1.0);
}

float cloudLayerBody(vec3 q, float h, float coverageScale) {
  if (h <= 0.0 || h >= 1.0) return 0.0;
  vec3 weather = sampleCloudWeather(q.xz / 96000.0 + vec2(0.37, 0.59));
  float overcast = smoothstep(0.55, 0.95, coverageScale);
  float rawCoverage = weather.r * coverageScale * 2.45;
  float coverage = clamp(rawCoverage, 0.0, 1.0);
  if (overcast > 0.001) {
    // Fill gaps between discrete weather cells with a shifted macro field.
    vec2 macroXZ = vec2(
      q.x * 0.866 - q.z * 0.5,
      q.x * 0.5 + q.z * 0.866
    );
    vec3 macroWeather = sampleCloudWeather(macroXZ / 155000.0 + vec2(0.11, 0.73));
    float floorCov = mix(0.68, 0.98, macroWeather.r * 0.6 + weather.r * 0.4);
    coverage = clamp(max(rawCoverage, floorCov * overcast), 0.0, 1.0);
  }
  if (coverage < 0.03) return 0.0;
  float baseHeight = mix(
    0.04 + weather.b * 0.2,
    0.09 + weather.b * 0.06,
    overcast
  );
  float y = (h - baseHeight) / (1.0 - baseHeight);
  if (y <= 0.0) return 0.0;
  vec3 shapeUV = vec3(q.x + h * 240.0, q.y * 1.25, q.z - h * 180.0) / 9400.0;
  float localHeight;
  float mass = sampleCloudBody(shapeUV, coverage, overcast, localHeight);
  float top = mix(0.43, 0.94, weather.g) + (localHeight - 0.5) * 0.38;
  top = mix(top, mix(0.68, 0.92, weather.g), overcast * 0.5);
  float base = smoothstep(0.0, mix(0.2, 0.12, weather.g) + overcast * 0.12, y);
  float crown = 1.0 - smoothstep(top * 0.45, top, y);
  return base * crown * mass * smoothstep(0.03, 0.35, coverage);
}

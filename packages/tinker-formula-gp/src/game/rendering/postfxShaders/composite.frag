uniform sampler2D tDiffuse;
uniform sampler2D tBloom;
uniform sampler2D tDirt;
uniform sampler3D uLut;

uniform float uExposure;
uniform float uBloom;
uniform float uDirt;
uniform float uAberration;
uniform float uDistortion;
uniform vec3 uSunScreen; // xy = uv, z = visibility
uniform float uFlare;
uniform float uAspect;
uniform float uLutSize;
uniform float uLutMix;
uniform float uSaturation;
uniform bool uRainGrade;
uniform vec3 uSlope;
uniform vec3 uOffset;
uniform vec3 uPower;
uniform float uHighlightRolloff;
varying vec2 vUv;
/*__DEPTH_GLSL__*/
/*__ACES_GLSL__*/
/*__LUMA_GLSL__*/

// Barrel distortion and per-channel lateral chromatic aberration in one UV warp.
vec2 warp(vec2 uv, float k) {
  vec2 c = uv - 0.5;
  float r2 = dot(c, c);
  return 0.5 + c * (1.0 + k * r2);
}

vec3 sampleScene(vec2 uv) {
  if (uAberration < 1e-6 && uDistortion < 1e-6)
    return texture(tDiffuse, uv).rgb;
  float d = uDistortion;
  float a = uAberration;
  vec3 c;
  c.r = texture(tDiffuse, warp(uv, d - a)).r;
  c.g = texture(tDiffuse, warp(uv, d)).g;
  c.b = texture(tDiffuse, warp(uv, d + a)).b;
  return c;
}

vec3 lensFlare(vec2 uv, float vis) {
  vec2 sp = uSunScreen.xy;
  vec2 d = (uv - sp) * vec2(uAspect, 1.0);
  float dist = length(d);

  // Anamorphic streak and two-lobe halo.
  float streak = exp(-abs(d.x) * 7.0) * exp(-abs(d.y) * 300.0);
  float glow = exp(-dist * 14.0) * 0.22 + exp(-dist * 46.0) * 0.55;
  vec3 flare = vec3(1.0, 0.91, 0.78) * glow;
  flare += vec3(0.45, 0.68, 1.0) * streak * 0.55;

  // Ghosts march along the sun -> centre axis, alternating warm/cool.
  vec2 axis = vec2(0.5) - sp;
  for (int i = 0; i < 5; i++) {
    float k = float(i);
    vec2 g = sp + axis * (0.42 + k * 0.36);
    float gd = length((uv - g) * vec2(uAspect, 1.0));
    float s = 0.03 + k * 0.022;
    float ring =
      smoothstep(s, s * 0.55, gd) *
      (1.0 - smoothstep(s * 0.45, 0.0, gd) * 0.75);
    vec3 tint =
      mod(k, 2.0) < 1.0
        ? vec3(0.95, 0.52, 0.3)
        : vec3(0.3, 0.62, 1.0);
    flare += tint * ring * 0.085;
  }
  return flare * vis;
}

void main() {
  // Exposure is applied exactly once here to scene-referred linear radiance;
  // the bloom prefilter already applied the same scalar, so bloom is added in
  // exposed space and must not be multiplied again.
  vec3 col = sampleScene(vUv) * uExposure;

  float redEmission = smoothstep(0.55, 1.95, col.r - 5.0 * max(col.g, col.b));
  vec3 bloom = texture(tBloom, warp(vUv, uDistortion)).rgb;
  vec3 dirt = texture(tDirt, vUv).rgb;
  col += bloom * uBloom * (1.0 + dirt * uDirt * 6.0);

  // Sun flare, occluded by anything the depth buffer says is in the way.
  if (uFlare > 0.0 && uSunScreen.z > 0.0) {
    float open = 0.0;
    for (int i = 0; i < 5; i++) {
      float a = float(i) * 1.2566;
      vec2 o = vec2(cos(a), sin(a)) * 0.012;
      vec2 u = clamp(
        uSunScreen.xy + vec2(o.x / uAspect, o.y),
        vec2(0.001),
        vec2(0.999)
      );
      open += step(0.9999, rawDepth(u));
    }
    open /= 5.0;
    float vis = uSunScreen.z * open;
    col += lensFlare(vUv, vis) * uFlare * (1.0 + dirt.r * uDirt * 3.0);
  }

  // Scene-referred grade (ASC CDL).
  col = pow(max(col * uSlope + uOffset, vec3(0.0)), uPower);
  // Gentle highlight desaturation before tone mapping keeps sunlit carbon and
  // white paint from clipping flat.
  float l = luma(col);
  col = mix(col, vec3(l), clamp((l - 1.0) * uHighlightRolloff, 0.0, 0.6));

  // The only tone map: renderer.toneMapping is NoToneMapping so exposed
  // scene-referred linear values are mapped exactly here.
  col = acesFitted(col);

  // Display-referred grade.
  col = clamp(col, 0.0, 1.0);
  // sRGB transfer; the LUT operates on display values.
  vec3 srgb = mix(
    col * 12.92,
    1.055 * pow(col, vec3(1.0 / 2.4)) - 0.055,
    step(0.0031308, col)
  );

  float px = 1.0 / uLutSize;
  vec3 uvw = vec3(0.5 * px) + clamp(srgb, 0.0, 1.0) * (1.0 - px);
  vec3 graded = texture(uLut, uvw).rgb;
  srgb = mix(srgb, graded, uLutMix);

  float gLum = luma(srgb);
  srgb = mix(vec3(gLum), srgb, uSaturation);

  if (uRainGrade) {
    float metres = linearDepth(warp(vUv, uDistortion));
    float outside = smoothstep(0.8, 3.5, metres);
    float mist = 1.0 - exp(-0.016 * max(metres - 1.0, 0.0));
    mist = mix(mist, 1.0, 0.24 * outside);
    float lamp = smoothstep(0.83, 1.0, gLum);
    float horizon = smoothstep(0.49, 0.98, vUv.y);
    vec3 haze = mix(vec3(0.22, 0.265, 0.35), vec3(0.11, 0.15, 0.21), horizon);
    // The sky dome leaves depth at the far plane. Reveal the cloud shading
    // above the horizon while keeping distant scenery in the rain.
    float sky = smoothstep(0.85 * uFar, uFar, metres);
    float cloudDetail = sky * smoothstep(0.59, 0.9, vUv.y);
    // Keep luminous instruments and floodlights legible through the spray.
    vec3 wet = mix(vec3(gLum), srgb, mix(0.66, 0.38, outside));
    wet *= mix(vec3(0.86, 0.89, 0.94), vec3(0.42, 0.48, 0.58), outside);
    wet += vec3(0.017, 0.024, 0.036) * (1.0 - gLum);
    wet = mix(wet, haze, mist * (0.87 - 0.18 * cloudDetail));
    wet += vec3(0.22, 0.24, 0.27) * cloudDetail * sqrt(max(gLum, 0.0));
    srgb = mix(wet, srgb, max(lamp, redEmission));
  }

  gl_FragColor = vec4(max(srgb, vec3(0.0)), 1.0);
}

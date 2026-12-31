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
uniform bool uRainSoftFocus;
uniform bool uOvercastGrade;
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
  // Keep sharp wet silhouettes and their reflected edges registered in RGB.
  if (uRainGrade) return texture(tDiffuse, warp(uv, d)).rgb;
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
  // Exposure is applied once here (matching bloom prefilter).
  vec2 warpedUv = warp(vUv, uDistortion);
  vec3 col = sampleScene(vUv);
  float distanceFade = 0.0;
  float metres = 0.0;
  if (uRainGrade) {
    metres = linearDepth(warpedUv);
    distanceFade = smoothstep(16.0, 125.0, metres);
    if (uRainSoftFocus && distanceFade > 0.0) {
      vec2 radius = 0.0018 * distanceFade * vec2(1.0 / uAspect, 1.0);
      vec3 soft = col;
      float weight = 1.0;
      for (int i = 0; i < 4; i++) {
        vec2 direction = vec2(i < 2 ? -1.0 : 1.0, i % 2 == 0 ? -1.0 : 1.0);
        vec2 tap = clamp(warpedUv + direction * radius, 0.0, 1.0);
        // Keep nearby silhouettes from bleeding into the softened background.
        float farTap = smoothstep(0.55, 0.85, linearDepth(tap) / metres);
        soft += texture(tDiffuse, tap).rgb * farTap;
        weight += farTap;
      }
      col = mix(col, soft / weight, distanceFade * 0.52);
    }
  }
  col *= uExposure;
  float redEmission = smoothstep(0.55, 1.95, col.r - 5.0 * max(col.g, col.b));
  float peak = max(col.r, max(col.g, col.b));
  if (uOvercastGrade || uRainGrade) {
    // Compress bright sky reflections before tone mapping washes out the paint.
    float rolloff = uRainGrade ? 0.62 * (1.0 - redEmission) : 0.45;
    col /= 1.0 + rolloff * max(peak - 0.55, 0.0);
  } else {
    // Tame glaring white markings and specular spikes in clear sun so overall exposure can stay open.
    col /= 1.0 + 0.22 * (1.0 - redEmission) * max(peak - 0.68, 0.0);
  }

  bool flare = uFlare > 0.0 && uSunScreen.z > 0.0;
  vec3 dirt = vec3(0.0);
  if (uDirt > 0.0 && (uBloom > 0.0 || flare)) {
    dirt = texture(tDirt, vUv).rgb;
  }
  if (uBloom > 0.0) {
    vec3 bloom = texture(tBloom, warpedUv).rgb;
    col += bloom * uBloom * (1.0 + dirt * uDirt * 6.0);
  }

  // Sun flare, occluded by anything the depth buffer says is in the way.
  if (flare) {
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
  // Highlight desaturation before tone mapping.
  float l = luma(col);
  col = mix(col, vec3(l), clamp((l - 1.0) * uHighlightRolloff, 0.0, 0.6));

  // Only tone map in the pipeline (renderer.toneMapping is NoToneMapping).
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
    float lamp = smoothstep(0.83, 1.0, gLum);
    float horizon = smoothstep(0.49, 0.98, vUv.y);
    vec3 haze = mix(
      vec3(0.145, 0.165, 0.195),
      vec3(0.095, 0.11, 0.135),
      horizon
    );
    vec3 wet = srgb * mix(0.95, 0.82, distanceFade);
    wet = mix(wet, haze, distanceFade * 0.2);
    srgb = mix(wet, srgb, max(lamp * (1.0 - 0.8 * distanceFade), redEmission));
    float wetLum = luma(srgb);
    float warmPaint = smoothstep(0.06, 0.3, srgb.r - srgb.b);
    float saturation = mix(
      mix(0.84, 0.72, distanceFade),
      1.06,
      max(warmPaint, redEmission)
    );
    srgb = mix(vec3(wetLum), srgb, saturation);

    // Deepen storm gloom in surrounding trees & stands while preserving shadow form, wet reflections, and lamps.
    float shadow = 1.0 - smoothstep(0.1, 0.56, wetLum);
    float coolShadow = shadow * (1.0 - max(warmPaint, redEmission));
    srgb *= mix(0.9, 1.0, smoothstep(0.08, 0.72, wetLum));
    srgb *= vec3(1.0) + vec3(-0.1, 0.01, 0.12) * coolShadow;
    // Cool silver reflections while preserving warm paint and rain lights.
    float silver = smoothstep(0.18, 0.55, wetLum) * (1.0 - warmPaint);
    srgb *= vec3(1.0) + vec3(-0.06, -0.025, 0.015) * silver;
    float highlight = smoothstep(0.7, 0.98, wetLum);
    srgb = mix(srgb, vec3(luma(srgb)), highlight * 0.16 * (1.0 - warmPaint));
  }

  if (uOvercastGrade) {
    // Cool cloud-cover grade without crushing tree & bodywork shadows.
    float grey = luma(srgb);
    float midtones = grey * (1.0 - grey);
    srgb += midtones * vec3(0.035, 0.06, 0.105);
    srgb *= mix(0.97, 1.0, smoothstep(0.06, 0.46, grey));
    float warmPaint = smoothstep(0.08, 0.35, srgb.r - srgb.b);
    srgb = mix(vec3(luma(srgb)), srgb, mix(0.76, 0.92, warmPaint));
  }

  if (!uRainGrade && !uOvercastGrade) {
    // Keep neutral daylight white balance with cool sky-tinted deep shadows without flattening cast shadow contrast.
    vec3 daylight = clamp(srgb, 0.0, 1.0);
    srgb =
      daylight +
      vec3(0.002, 0.005, 0.012) * (1.0 - smoothstep(0.0, 0.24, gLum));
    srgb = mix(vec3(luma(srgb)), srgb, 1.02);
  }

  gl_FragColor = vec4(max(srgb, vec3(0.0)), 1.0);
}

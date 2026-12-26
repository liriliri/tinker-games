precision highp float;

varying vec3 vDir;

uniform vec3 uSunDir;
uniform vec3 uHorizonColor;
uniform float uHazeAmount;
uniform float uOvercast;
uniform float uSeed;
uniform float uElevationScale;
uniform float uLinearOutput;

// Classic Inigo Quilez ("Elevated") rotated-octave FBM with derivative erosion.
const mat2 M2 = mat2(0.80, -0.60, 0.60, 0.80);

float hash21(vec2 p) {
  p = 50.0 * fract(p * 0.3183099 + vec2(0.71, 0.113));
  return -1.0 + 2.0 * fract(p.x * p.y * (p.x + p.y));
}

// Smooth value noise returning vec3(value, dF/dx, dF/dy).
vec3 noised(vec2 x) {
  vec2 i = floor(x);
  vec2 f = fract(x);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);

  float a = hash21(i + vec2(0.0, 0.0));
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));

  float k0 = a;
  float k1 = b - a;
  float k2 = c - a;
  float k3 = a - b - c + d;

  return vec3(
    k0 + k1 * u.x + k2 * u.y + k3 * u.x * u.y,
    du * vec2(k1 + k3 * u.y, k2 + k3 * u.x)
  );
}

// Derivative-damped FBM produces realistic eroded ridges and soft valley floors.
float terrainFbm(vec2 p, int octaves) {
  float a = 0.0;
  float b = 1.0;
  vec2 d = vec2(0.0);
  for (int i = 0; i < 9; i++) {
    if (i >= octaves) break;
    vec3 n = noised(p);
    d += n.yz;
    a += b * (n.x * 0.5 + 0.5) / (1.0 + dot(d, d) * 0.45);
    b *= 0.5;
    p = M2 * p * 2.0;
  }
  return a;
}

// 360-degree seamless alpine ring heightfield around the origin.
float terrainHeight(vec2 xz, float seed, float elevScale, int octaves) {
  float r = length(xz);
  // Rise smoothly from flat valley (r < 900) into sweeping mountain ring (1200..4200).
  float ring = smoothstep(850.0, 2300.0, r) * (1.0 - smoothstep(4200.0, 6200.0, r) * 0.25);
  if (ring <= 0.001) return -2.0;
  vec2 p = xz * 0.00235 + vec2(seed * 3.17, seed * 7.43);
  float h = terrainFbm(p, octaves);
  // Stronger ridged crest term creates more distinct pointed peaks.
  float crest = 1.0 - abs(noised(p * 1.35 + vec2(11.3, 5.7)).x);
  float lifted = max(0.0, h * 0.58 + pow(crest, 1.8) * 0.68 - 0.12);
  return lifted * 640.0 * ring * elevScale;
}

vec3 calcNormal(vec2 xz, float eps, float seed, float elevScale) {
  float hL = terrainHeight(xz - vec2(eps, 0.0), seed, elevScale, 9);
  float hR = terrainHeight(xz + vec2(eps, 0.0), seed, elevScale, 9);
  float hD = terrainHeight(xz - vec2(0.0, eps), seed, elevScale, 9);
  float hU = terrainHeight(xz + vec2(0.0, eps), seed, elevScale, 9);
  return normalize(vec3(hL - hR, 2.0 * eps, hD - hU));
}

float calcShadow(vec3 ro, vec3 rd, float seed, float elevScale) {
  float res = 1.0;
  float t = 25.0;
  for (int i = 0; i < 20; i++) {
    vec3 p = ro + rd * t;
    float h = terrainHeight(p.xz, seed, elevScale, 4);
    float diff = p.y - h;
    res = min(res, clamp(10.0 * diff / t, 0.0, 1.0));
    if (res < 0.02 || t > 2200.0) break;
    t += clamp(diff * 0.45, 35.0, 180.0);
  }
  return clamp(res, 0.0, 1.0);
}

void main() {
  vec3 rd = normalize(vDir);
  if (rd.y > 0.38 || rd.y < -0.14) discard;

  vec3 sunDir = length(uSunDir) > 0.01 ? normalize(uSunDir) : normalize(vec3(0.55, 0.36, -0.75));
  vec3 horizonCol = length(uHorizonColor) > 0.001 ? uHorizonColor : vec3(0.60, 0.71, 0.84);
  float hazeScale = uHazeAmount > 0.0 ? uHazeAmount : 1.0;
  float overcast = clamp(uOvercast, 0.0, 1.0);
  float elevScale = uElevationScale > 0.0 ? uElevationScale : 1.0;

  // Viewer sits slightly above the valley floor looking outward at the mountain ring.
  vec3 ro = vec3(0.0, 26.0, 0.0);

  // Adaptive raymarch against the 3D alpine heightfield.
  // Track prevT strictly outside the surface so bisection always brackets the real crossing.
  float t = 800.0;
  float prevT = t;
  float tMax = 5600.0;
  float hitT = -1.0;
  for (int i = 0; i < 180; i++) {
    vec3 p = ro + rd * t;
    float h = terrainHeight(p.xz, uSeed, elevScale, 6);
    float d = p.y - h;
    if (d <= 0.0) {
      hitT = t;
      break;
    }
    prevT = t;
    t += max(6.0, d * 0.28 + 0.003 * t);
    if (t > tMax) break;
  }

  if (hitT < 0.0) discard;

  // Binary refine strictly inside [prevT, hitT] using the same octave count as the march.
  float lo = prevT;
  float hi = hitT;
  for (int j = 0; j < 10; j++) {
    float mid = 0.5 * (lo + hi);
    vec3 p = ro + rd * mid;
    if (p.y <= terrainHeight(p.xz, uSeed, elevScale, 6)) hi = mid;
    else lo = mid;
  }
  hitT = 0.5 * (lo + hi);
  vec3 pos = ro + rd * hitT;
  vec3 nrm = calcNormal(pos.xz, max(1.0, hitT * 0.00095), uSeed, elevScale);

  // Add fine crag/canopy micro-relief to the shading normal so slopes don't look smooth.
  vec2 detailP = pos.xz * 0.022 + vec2(uSeed * 2.3, -uSeed * 1.1);
  vec3 detailN1 = noised(detailP);
  vec3 detailN2 = noised(M2 * detailP * 2.7 + vec2(7.1, 3.4));
  vec2 bump = (detailN1.yz * 0.65 + detailN2.yz * 0.45);
  float fineVar = clamp(0.5 + 0.35 * detailN1.x + 0.25 * detailN2.x, 0.0, 1.0);
  nrm = normalize(nrm + vec3(-bump.x * 0.22, 0.0, -bump.y * 0.22));

  // Varied alpine biomes: mix lush forest, dry olive scrub, and bare rocky mountains.
  float slope = clamp(nrm.y, 0.0, 1.0);
  float elev = clamp(pos.y / (420.0 * elevScale), 0.0, 1.2);
  float var = clamp(terrainFbm(pos.xz * 0.0085 + vec2(uSeed * 1.9, 4.7), 5) * 0.6, 0.0, 1.0);
  float macroPatch = clamp(
    noised(pos.xz * 0.0014 + vec2(uSeed * 5.1, 9.3)).x * 0.5 +
    noised(pos.xz * 0.0031 + vec2(-2.7, uSeed * 2.9)).x * 0.35 +
    0.5,
    0.0,
    1.0
  );

  // Geological strata and mineral tinting on bare rock faces.
  float strata = 0.5 + 0.5 * sin(pos.y * 0.22 + var * 6.5 + detailN1.x * 1.8);
  vec3 darkSlate = vec3(0.11, 0.12, 0.13);
  vec3 warmRock = vec3(0.24, 0.21, 0.17);
  vec3 greyRock = vec3(0.19, 0.20, 0.19);
  vec3 rockCol = mix(darkSlate, mix(greyRock, warmRock, macroPatch), clamp(strata * 0.55 + fineVar * 0.45, 0.0, 1.0));
  rockCol *= 0.78 + 0.42 * fineVar;

  // Forest & dry scrub palette with natural patches.
  vec3 deepPine = vec3(0.04, 0.11, 0.045);
  vec3 lushForest = vec3(0.10, 0.20, 0.07);
  vec3 oliveScrub = vec3(0.15, 0.18, 0.08);
  vec3 dryMoss = vec3(0.18, 0.17, 0.10);
  vec3 vegCol = mix(
    mix(deepPine, lushForest, var),
    mix(oliveScrub, dryMoss, fineVar),
    smoothstep(0.32, 0.78, macroPatch)
  );
  // Subtle micro-contrast mimics dense tree canopies and gullies.
  vegCol *= 0.75 + 0.48 * fineVar;

  // Keep lower and mid slopes forested; expose bare rock only on very steep cliff faces
  // and the highest peak tips (never whole bald mountains).
  float slopeMask = smoothstep(0.24, 0.44, slope + (var - 0.5) * 0.12);
  float treelineNoise = (var - 0.5) * 0.24 + (macroPatch - 0.5) * 0.36;
  float altMask = 1.0 - smoothstep(0.80 + treelineNoise, 1.12 + treelineNoise, elev);
  // Guarantee vegetation across the lower and mid flanks of every mountain.
  float summitZone = smoothstep(0.62, 0.88, elev);
  float greenMask = clamp(slopeMask * mix(1.0, altMask, summitZone), 0.0, 1.0);
  // Crevice darkening along steep lower gullies.
  float ao = clamp(0.62 + 0.38 * smoothstep(0.0, 0.5, fineVar) * (0.4 + 0.6 * slope), 0.45, 1.0);
  vec3 albedo = mix(rockCol, vegCol, greenMask) * ao;
  // Desaturate and darken foliage under overcast / rain so distant mountains never look neon green.
  float albedoLuma = dot(albedo, vec3(0.2126, 0.7152, 0.0722));
  albedo = mix(albedo, vec3(albedoLuma) * 0.72, overcast * 0.76);

  // Direct sunlight + soft shadow + cool sky hemisphere fill.
  float sha = calcShadow(pos + nrm * 4.0, sunDir, uSeed, elevScale);
  float sunAtten = mix(1.0, 0.12, overcast);
  float dif = clamp(dot(nrm, sunDir), 0.0, 1.0) * sha * sunAtten;
  float skyFill = clamp(0.5 + 0.5 * nrm.y, 0.0, 1.0);
  float bounce = clamp(0.5 - 0.5 * nrm.y, 0.0, 1.0);
  vec3 skyAmb = mix(
    mix(vec3(0.32, 0.44, 0.62), horizonCol * 0.85, 0.35),
    horizonCol * 0.78,
    overcast
  );

  vec3 lin = albedo * (
    vec3(2.1, 1.9, 1.65) * dif +
    skyAmb * skyFill +
    vec3(0.14, 0.12, 0.10) * mix(1.0, 0.35, overcast) * bounce
  );

  // Atmospheric aerial perspective fading distant ranges into the horizon haze / rain mist.
  float fog = 1.0 - exp(-pow(hitT * 0.00022 * hazeScale, 1.35));
  float heightFog = exp(-max(pos.y, 0.0) * 0.0055) * smoothstep(900.0, 3200.0, hitT) * 0.30 * hazeScale;
  float maxFog = mix(0.86, 0.93, overcast);
  fog = clamp(fog + heightFog + overcast * 0.24, 0.0, maxFog);
  vec3 sunGlow = vec3(1.0, 0.82, 0.62) * pow(clamp(dot(rd, sunDir), 0.0, 1.0), 8.0) * 0.25 * (1.0 - overcast);
  vec3 col = mix(lin, horizonCol + sunGlow, fog);

  // Convert linear to display-ready sRGB approximation when rendered standalone.
  if (uLinearOutput < 0.5) {
    col = col / (vec3(1.0) + col * 0.45);
    col = pow(max(col, vec3(0.0)), vec3(0.4545));
  }

  float edgeFade = smoothstep(0.36, 0.26, rd.y);
  gl_FragColor = vec4(col, edgeFade);
}

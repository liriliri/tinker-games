precision highp float;

varying vec3 vDir;

uniform vec3 uSunDir;
uniform vec3 uHorizonColor;
uniform float uHazeAmount;
uniform float uOvercast;
uniform float uSeed;
uniform float uSnowLineOffset;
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

// Ridge amplitudes sum to at most 1 / (1 - 0.52). Foothills vanish
// above relief 0.85, so the maximum is (0.21 + 0.68 / 0.48) * 640.
const float MAX_HEIGHT = 1050.0;

float biomeFbm(vec2 p) {
  float a = 0.0;
  float b = 1.0;
  vec2 d = vec2(0.0);
  for (int i = 0; i < 5; i++) {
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
  vec2 p = xz * 0.00135 + vec2(seed * 3.17, seed * 7.43);
  // Gradient-warped ridges, adapted from de Carpentier's Swiss turbulence.
  // https://www.decarpentier.nl/scape-procedural-extensions
  float relief = 0.0;
  float amplitude = 1.0;
  for (int i = 0; i < octaves; i++) {
    vec3 n = noised(p);
    float ridge = 1.0 - abs(n.x);
    relief += amplitude * ridge * ridge;
    // Carry the broad slope into finer bands, damping detail on valley floors.
    p = M2 * (p - 0.16 * amplitude * n.x * n.yz) * 2.07 + vec2(3.2, 1.7);
    amplitude *= 0.52 * smoothstep(0.0, 0.72, relief);
  }
  float height = 0.21 + relief * 0.68;
  if (relief < 0.85) {
    float foothills = 0.5 + 0.5 * noised(xz * 0.004 + vec2(seed, 2.4)).x;
    height += foothills * 0.29 * (1.0 - smoothstep(0.0, 0.85, relief));
  }
  return height * 640.0 * ring * elevScale;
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
    // The lower edge of the soft-shadow cone clears all remaining terrain.
    if (rd.y >= 0.1 && p.y - 0.1 * t > MAX_HEIGHT * elevScale) break;
    float h = terrainHeight(p.xz, seed, elevScale, 4);
    float diff = p.y - h;
    res = min(res, clamp(10.0 * diff / t, 0.0, 1.0));
    if (res < 0.02 || t > 2200.0) break;
    t += clamp(diff * 0.45, 35.0, 180.0);
  }
  return res;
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

  // Sample the same horizontal radii at every elevation in a column.
  // A lower ray must hit any ridge seen by a higher ray. Adaptive strides
  // could exhaust the step budget in a valley and leave sky below a peak.
  float invHorizontal = 1.0 / length(rd.xz);
  float prevT = 800.0 * invHorizontal;
  float hitT = -1.0;
  for (int i = 0; i <= 300; i++) {
    float t = (800.0 + 16.0 * float(i)) * invHorizontal;
    vec3 p = ro + rd * t;
    if (p.y > MAX_HEIGHT * elevScale) break;
    if (p.y <= terrainHeight(p.xz, uSeed, elevScale, 6)) {
      hitT = t;
      break;
    }
    prevT = t;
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
  nrm = normalize(nrm + vec3(-bump.x * 0.11, 0.0, -bump.y * 0.11));

  // Varied alpine biomes: mix lush forest, dry olive scrub, and bare rocky mountains.
  float slope = clamp(nrm.y, 0.0, 1.0);
  float elev = clamp(pos.y / (420.0 * elevScale), 0.0, 1.2);
  float var = clamp(biomeFbm(pos.xz * 0.0085 + vec2(uSeed * 1.9, 4.7)) * 0.6, 0.0, 1.0);
  float macroPatch = clamp(
    noised(pos.xz * 0.0014 + vec2(uSeed * 5.1, 9.3)).x * 0.5 +
    noised(pos.xz * 0.0031 + vec2(-2.7, uSeed * 2.9)).x * 0.35 +
    0.5,
    0.0,
    1.0
  );

  // Project onto the hillside as well as the ground to avoid stretching on cliffs.
  vec2 face = pos.xz + vec2(0.41, -0.77) * pos.y;
  // Blend two vertical projections around the ring, keeping crowns readable
  // even when a grazing ray sees a long stretch of ground in a single pixel.
  vec3 band = rd * 1850.0;
  float side = smoothstep(0.2, 0.8, rd.x * rd.x);
  float stand = noised(face * 0.042).x;
  // Use unclamped elevation so only the tallest ridges cross the snow line.
  float peakHeight = pos.y / (640.0 * elevScale);
  float snowLine = 1.18 + uSnowLineOffset + 0.065 * detailN1.x + 0.045 * detailN2.x;
  float snow = smoothstep(snowLine, snowLine + 0.09, peakHeight);
  snow *= smoothstep(0.48, 0.83, slope + 0.09 * stand);

  float crowns = mix(
    noised(M2 * band.xy * 0.29 + detailN1.x).x,
    noised(M2 * band.zy * 0.29 + detailN1.x).x,
    side
  );
  float grove = smoothstep(-0.36, 0.44, stand + 0.28 * crowns + var - 0.5);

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
  vegCol = mix(vegCol, deepPine, grove * 0.42);
  vegCol *= (0.7 + 0.55 * fineVar) * (1.0 + 0.14 * crowns + 0.16 * stand);

  // Expose rock on steep slopes and vary the tree line across the ridge.
  float slopeMask = smoothstep(0.42, 0.70, slope + (var - 0.5) * 0.22 + stand * 0.13);
  float treelineNoise = (var - 0.5) * 0.24 + (macroPatch - 0.5) * 0.36;
  float altMask = 1.0 - smoothstep(0.80 + treelineNoise, 1.12 + treelineNoise, elev);
  // Restrict the altitude cutoff to the summit zone.
  float summitZone = smoothstep(0.62, 0.88, elev);
  float greenMask = clamp(slopeMask * mix(1.0, altMask, summitZone), 0.0, 1.0);
  vec3 rockCol = vec3(0.0);
  if (greenMask < 1.0 && snow < 1.0) {
    // Compare with the surrounding terrain to shade gullies and exposed spurs.
    float radius = 0.012 * hitT;
    vec2 stepXZ = vec2(radius, 0.0);
    float rim = 0.25 * (
      terrainHeight(pos.xz + stepXZ, uSeed, elevScale, 6) +
      terrainHeight(pos.xz - stepXZ, uSeed, elevScale, 6) +
      terrainHeight(pos.xz + stepXZ.yx, uSeed, elevScale, 6) +
      terrainHeight(pos.xz - stepXZ.yx, uSeed, elevScale, 6)
    );
    float exposure = smoothstep(-0.22, 0.22, (pos.y - rim) / radius);
    vec3 slate = vec3(0.082, 0.094, 0.11);
    vec3 granite = mix(vec3(0.21, 0.215, 0.21), vec3(0.245, 0.218, 0.18), macroPatch);
    rockCol = mix(slate, granite, exposure);
    rockCol *= 0.78 + 0.4 * fineVar + 0.12 * detailN2.x;
  }
  // Crevice darkening along steep lower gullies.
  float ao = clamp(0.62 + 0.38 * smoothstep(0.0, 0.5, fineVar) * (0.4 + 0.6 * slope), 0.45, 1.0);
  vec3 albedo = mix(rockCol, vegCol, greenMask) * ao;
  // At grazing angles a single pixel spans many metres of valley floor.
  // Reduce subpixel mottling there while retaining the hillside lighting.
  float grazing = 1.0 - smoothstep(0.02, 0.23, abs(dot(nrm, rd)));
  vec3 meadow = mix(deepPine, oliveScrub, 0.48 + 0.16 * crowns);
  albedo = mix(albedo, meadow, 0.78 * grazing * greenMask);
  // Desaturate and darken foliage under overcast / rain so distant mountains never look neon green.
  float albedoLuma = dot(albedo, vec3(0.2126, 0.7152, 0.0722));
  albedo = mix(albedo, vec3(albedoLuma) * 0.72, overcast * 0.76);

  albedo = mix(albedo, vec3(0.78, 0.84, 0.91), snow);

  // Direct sunlight + soft shadow + cool sky hemisphere fill.
  float dif = clamp(dot(nrm, sunDir), 0.0, 1.0);
  if (dif > 0.0) {
    dif *= calcShadow(pos + nrm * 4.0, sunDir, uSeed, elevScale);
    dif *= mix(1.0, 0.12, overcast);
  }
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

  float edgeFade = 1.0 - smoothstep(0.26, 0.36, rd.y);
  gl_FragColor = vec4(col, edgeFade);
}

precision highp float;

varying vec3 vDir;

uniform vec3 uSunDir;
uniform float uSunIrradiance;
uniform float uMultiScatter;
uniform float uHazeMulti;
uniform vec3 uSkyTint;
uniform float uMieG;
uniform float uTurbidity;
uniform vec3 uGroundColour;
uniform float uIntensity;
uniform float uMaxRadiance;
uniform float uViewAltitude;

uniform float uSunAngularRadius;
uniform float uSunDiscIntensity;

uniform float uCloudCoverage;
uniform float uCloudDensity;
uniform float uCloudBase;
uniform float uCloudThickness;
uniform float uCloudScale;
uniform vec3 uCloudOffset;
uniform float uCloudAbsorption;
uniform float uCloudGain;
uniform float uCloudAmbient;
uniform float uCloudContrast;
uniform float uCloudErosion;
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;

uniform float uCirrusHeight;
uniform float uCirrusAmount;
uniform float uCirrusOpacity;
uniform float uCirrusGain;

uniform float uDitherFrame;
uniform float uDisableDither;

uniform float uNight;
uniform vec3 uMoonDir;
uniform float uMoonIntensity;

/*__ATMOSPHERE_GLSL__*/
/*__NOISE_GLSL__*/

/*__CLOUD_FIELD_GLSL__*/

// Low clouds

float remap01(float x, float lo, float hi) {
  return clamp((x - lo) / max(hi - lo, 1e-4), 0.0, 1.0);
}

float cloudShape(vec3 p) {
  float h = (length(p) - R_GROUND - uCloudBase) / uCloudThickness;
  return cloudLayerBody((p + uCloudOffset) * uCloudScale, h, uCloudCoverage);
}

float cloudDetail(vec3 p, float density) {
  vec3 q = (p + uCloudOffset) * uCloudScale;
  float distanceXZ = length(p.xz);
  float far = smoothstep(22000.0, 95000.0, distanceXZ);
  // Fade erosion once the march can no longer resolve fine detail.
  float strength =
    uCloudErosion * (0.14 + 0.32 * (1.0 - density)) * (1.0 - far * 0.78);
  #ifdef CLOUD_FINE_DETAIL
  // Break up soft edges with a second, finer volume near the viewer.
  float fine = 1.0 - smoothstep(6000.0, 26000.0, distanceXZ);
  if (fine > 0.0) {
    float detail = textureLod(uCloudNoise, q.zxy / 2100.0, 0.0).g;
    strength *= 1.0 + fine * (detail - 0.5) * 1.45;
  }
  #endif
  return erodeCloudBody(
    q / 5400.0 + vec3(0.12, 0.31, 0.43),
    density,
    strength
  ) *
  uCloudDensity;
}

vec3 softCeiling(vec3 radiance, float ceiling) {
  float l = max(luma(radiance), 1e-5);
  return radiance * (1.0 / pow(1.0 + pow(l / ceiling, 3.0), 0.33333));
}

// A cone of shadow samples lets nearby billows occlude the sun.
float cloudLightDepth(vec3 p, vec3 sun, vec3 ta, vec3 tb, float jitter) {
  float ds = uCloudThickness * 0.062;
  // Jitter the shadow samples to avoid visible shells.
  float t = ds * (0.18 + 0.82 * jitter);
  float acc = 0.0;
  for (int i = 0; i < CLOUD_LIGHT_STEPS; i++) {
    float a = float(i) * 2.39996 + jitter * 6.2831853;
    vec3 off = (ta * cos(a) + tb * sin(a)) * t * 0.33;
    vec3 samplePos = p + sun * t + off;
    float body = cloudShape(samplePos);
    float density = body * uCloudDensity;
    #ifdef CLOUD_FINE_DETAIL
    // Resolve local self-shadowing before the cone grows wider than a billow.
    if (i < 3 && body > 0.0015) density = cloudDetail(samplePos, body);
    #endif
    acc += density * ds;
    t += ds;
    ds *= 1.45;
  }
  acc +=
    cloudShape(p + sun * (t + uCloudThickness * 0.9)) *
    uCloudDensity *
    uCloudThickness *
    0.85;
  return acc;
}

// Returns premultiplied radiance and reports transmission and the first cloud hit.
vec3 marchClouds(
  vec3 ro,
  vec3 rd,
  vec3 sun,
  float dither,
  float ceilL,
  out float transmittance,
  out float firstHit
) {
  transmittance = 1.0;
  firstHit = 1e9;
  if (uCloudDensity <= 0.001 || uCloudCoverage <= 0.001) return vec3(0.0);
  if (raySphereNear(ro, rd, R_GROUND) > 0.0) return vec3(0.0);

  float rBase = R_GROUND + uCloudBase;
  float rTop = R_GROUND + uCloudBase + uCloudThickness;
  float tNear = raySphereFar(ro, rd, rBase);
  float tFar = raySphereFar(ro, rd, rTop);
  if (tFar <= 0.0) return vec3(0.0);
  tNear = max(tNear, 0.0);
  if (tFar <= tNear) return vec3(0.0);

  float span = min(tFar - tNear, CLOUD_RANGE);
  float tEnd = tNear + span;

  float dsUnit = uCloudThickness * CLOUD_DS_FRAC;

  // Longer empty strides at grazing angles keep the horizon within the sample budget.
  float skipScale = min(1.0 / max(abs(rd.y), 0.06), CLOUD_SKIP_MAX);

  float mu = dot(rd, sun);
  vec3 sunT = sunTransmittance(ro + vec3(0.0, uCloudBase, 0.0), sun);
  vec3 sunCol = sunT * uSunIrradiance * uCloudGain;

  vec3 ta = normalize(
    abs(sun.y) < 0.9
      ? cross(sun, vec3(0.0, 1.0, 0.0))
      : vec3(1.0, 0.0, 0.0)
  );
  vec3 tb = cross(sun, ta);

  vec3 acc = vec3(0.0);
  // Each scattering order has the same phase along the entire view ray.
  vec3 phase;
  float g = 1.0;
  for (int o = 0; o < 3; o++) {
    phase[o] =
      mix(hgPhase(mu, 0.48 * g), hgPhase(mu, -0.24 * g), 0.3) * 4.0 * PI;
    g *= 0.58;
  }
  float t = tNear + dsUnit * skipScale * dither;
  float ld = 0.0;
  bool refine = false;
  for (int i = 0; i < CLOUD_STEPS; i++) {
    if (transmittance < 0.008 || t >= tEnd) break;
    float ds = dsUnit * (1.0 + t * CLOUD_LOD_RATE);
    vec3 p = ro + rd * t;

    float dBase = cloudShape(p);

    #ifdef CLOUD_FINE_DETAIL
    // Keep near samples dense enough to resolve small gaps between billows.
    if (dBase <= 0.0015) {
      t += ds * 1.35;
      continue;
    }
    #else
    float dsSkip = ds * skipScale;

    if (dBase <= 0.0015) {
      t += dsSkip * 2.2;
      refine = true;
      continue;
    }
    if (refine) {
      // Rewind by less than the skip stride to refine the edge without repeating the same samples.
      refine = false;
      t = max(tNear, t - dsSkip * 1.3);
      continue;
    }
    #endif

    float d = cloudDetail(p, dBase);
    if (d > 0.0015) {
      if (firstHit > 1e8) firstHit = t;
      float alt = clamp(
        (length(p) - R_GROUND - uCloudBase) / uCloudThickness,
        0.0,
        1.0
      );
      if (transmittance > 0.16) ld = cloudLightDepth(p, sun, ta, tb, dither);
      float tau = ld * uCloudAbsorption;

      // Successively dimmer, broader scattering orders soften cloud interiors (Wrenninge).
      vec3 scattering = exp(-tau * vec3(1.0, 0.44, 0.44 * 0.44));
      vec3 direct =
        sunCol * dot(phase * vec3(1.0, 0.56, 0.56 * 0.56), scattering);

      float powder = 1.0 - exp(-tau * 3.4);
      direct *= mix(1.0, 0.3 + 0.7 * powder, 0.6 * clamp(-mu, 0.0, 1.0));

      float skyView = (0.3 + 0.7 * alt * alt) * exp(-tau * 0.1);
      vec3 ambCol = mix(uSkyHorizon, uSkyZenith, 0.3 + 0.55 * alt);
      ambCol = mix(vec3(luma(ambCol)), ambCol, 0.42 + 0.58 * alt);
      vec3 ambient =
        ambCol * skyView * uCloudAmbient +
        uGroundColour *
          uSunIrradiance *
          0.038 *
          (1.0 - alt) *
          (0.4 + 0.6 * max(sun.y, 0.0));

      vec3 S = direct + ambient;
      S = softCeiling(S, ceilL);

      float stepT = exp(-d * uCloudAbsorption * ds);
      acc += transmittance * S * (1.0 - stepT);
      transmittance *= stepT;
    }
    t += ds;
  }
  return acc;
}

// High cirrus

float cirrusDensity(vec3 p, float amount, float wind, float freq, float seed) {
  vec3 q = p + uCloudOffset * wind;
  // Warp the wind-aligned coordinates to break up straight cirrus bands.
  float curl = vnoise3(q * 0.000035 + seed) - 0.5;
  vec3 s = vec3(q.x * 0.000022, 0.0, q.z * 0.000094 + curl * 0.45) * freq;
  float cov = clamp(
    amount * (0.1 + 1.55 * vnoise3(s * 0.55 + 41.0 + seed)),
    0.0,
    0.95
  );
  float band = fbm3_3(s * 3.4 + vec3(3.1, 8.4, 1.7) + seed);
  float d = remap01(band, 1.0 - cov, 1.0 - cov * 0.34);
  if (d <= 0.0) return 0.0;
  float fine = fbm3_2(
    vec3(s.x * 7.0, 0.0, s.z * 24.0) + vec3(0.0, 21.0, 0.0) + seed
  );
  return remap01(d, 0.44 * fine * (1.0 - d), 1.0);
}

vec3 shadeCirrus(
  vec3 ro,
  vec3 rd,
  vec3 sun,
  vec3 skyL,
  float ceilL,
  float height,
  float amount,
  float opacity,
  float wind,
  float freq,
  float seed,
  inout float transmittance
) {
  if (amount <= 0.001) return vec3(0.0);
  if (raySphereNear(ro, rd, R_GROUND) > 0.0) return vec3(0.0);
  float t = raySphereFar(ro, rd, R_GROUND + height);
  if (t <= 0.0) return vec3(0.0);

  vec3 p = ro + rd * t;
  float d = cirrusDensity(p, amount, wind, freq, seed);
  if (d <= 0.002) return vec3(0.0);

  // Cap grazing optical depth so the veil does not close off the horizon.
  float slant = 1.0 / max(abs(rd.y), 0.055);
  float od = d * opacity * min(slant, 7.0);
  float alpha = 1.0 - exp(-od);

  float mu = dot(rd, sun);
  // Forward scattering brightens the cirrus when backlit.
  float ph = mix(hgPhase(mu, 0.82), hgPhase(mu, 0.1), 0.42) * 4.0 * PI;
  vec3 sunT = sunTransmittance(ro + vec3(0.0, height, 0.0), sun);
  vec3 S =
    sunT * uSunIrradiance * uCirrusGain * ph * exp(-od * 0.8) + skyL * 0.8;

  S = softCeiling(S, ceilL);

  float fade = smoothstep(55000.0, 210000.0, t);
  S = mix(S, uSkyHorizon, fade);
  alpha *= 1.0 - 0.35 * fade;

  transmittance *= 1.0 - alpha;
  return S * alpha;
}

vec3 starField(vec3 dir) {
  vec3 acc = vec3(0.0);
  vec3 g = dir * 260.0;
  vec3 c = floor(g);
  // Check neighboring cells so stars do not clip at cell borders.
  for (int x = 0; x <= 1; x++)
    for (int y = 0; y <= 1; y++)
      for (int z = 0; z <= 1; z++) {
        vec3 cell = c + vec3(float(x), float(y), float(z));
        float h = hash13(cell);
        if (h < 0.985) continue;
        vec3 jitter =
          vec3(hash13(cell + 3.1), hash13(cell + 7.7), hash13(cell + 13.3)) -
          0.5;
        float d = length(g - (cell + 0.5 + jitter * 0.8));
        float mag = pow(hash13(cell + 21.7), 3.0);
        vec3 tint = mix(
          vec3(0.72, 0.82, 1.0),
          vec3(1.0, 0.86, 0.68),
          hash13(cell + 41.3)
        );
        acc += tint * mag * exp(-d * d * 16.0);
      }
  return acc * 2.2;
}

void main() {
  vec3 dir = normalize(vDir);
  vec3 sun = normalize(uSunDir);
  vec3 ro = vec3(0.0, R_GROUND + uViewAltitude, 0.0);

  vec3 viewTransmittance;
  vec3 sky = atmosphereRadiance(ro, dir, sun, 1e9, viewTransmittance);
  // Sample ambient sky before the sun disc to keep direct sun radiance out of cloud ambient.
  vec3 skyBase = sky;

  float mu = dot(dir, sun);
  // Preserve the horizon, solar glow and twilight colours.
  float tint = smoothstep(0.0, 0.19, dir.y) * smoothstep(0.05, 0.35, sun.y);
  sky *= mix(vec3(1.0), uSkyTint, tint * (1.0 - smoothstep(0.9, 1.0, mu)));
  float cosR = cos(uSunAngularRadius);
  if (mu > cosR - 0.0004) {
    float theta = acos(clamp(mu, -1.0, 1.0));
    float r = theta / uSunAngularRadius;
    float edge = 1.0 - smoothstep(0.97, 1.02, r);
    float md = sqrt(max(0.0, 1.0 - min(r, 1.0) * min(r, 1.0)));
    vec3 limb = 1.0 - vec3(0.397, 0.503, 0.652) * (1.0 - md);
    vec3 discT = sunTransmittance(ro, sun);
    sky += limb * edge * uSunDiscIntensity * discT;
  }

  if (uNight > 0.001) {
    vec3 night = starField(dir) * smoothstep(-0.02, 0.1, dir.y);
    float mm = dot(dir, normalize(uMoonDir));
    float moonR = 0.0085;
    if (mm > cos(moonR) - 0.0006) {
      float rr = acos(clamp(mm, -1.0, 1.0)) / moonR;
      night +=
        vec3(1.0, 0.97, 0.9) *
        (1.0 - smoothstep(0.95, 1.03, rr)) *
        uMoonIntensity;
    }
    night +=
      vec3(0.55, 0.62, 0.85) * pow(max(mm, 0.0), 220.0) * uMoonIntensity * 0.05;
    sky += night * uNight * viewTransmittance;
  }

  #ifdef CLOUD_FINE_DETAIL
  const float dither = 0.5;
  #else
  float dither = mix(ign(gl_FragCoord.xy, uDitherFrame), 0.5, uDisableDither);
  #endif

  float ceilL = max(luma(uSkyHorizon), luma(uSkyZenith)) * uCloudContrast;

  // Accumulate the nearer cirrus sheet first so it attenuates the upper sheet.
  float cirrusT = 1.0;
  vec3 cirrus = shadeCirrus(
    ro,
    dir,
    sun,
    skyBase,
    ceilL,
    uCirrusHeight,
    uCirrusAmount,
    uCirrusOpacity,
    2.6,
    1.0,
    0.0,
    cirrusT
  );
  float cirrusTLow = cirrusT;
  cirrus +=
    shadeCirrus(
      ro,
      dir,
      sun,
      skyBase,
      ceilL,
      uCirrusHeight * 1.44,
      uCirrusAmount * 0.74,
      uCirrusOpacity * 0.62,
      3.9,
      1.5,
      137.0,
      cirrusT
    ) *
    cirrusTLow;
  sky = sky * cirrusT + cirrus;

  float cloudT;
  float cloudDist;
  vec3 cloud = marchClouds(ro, dir, sun, dither, ceilL, cloudT, cloudDist);
  if (cloudT < 0.999) {
    #ifdef CLOUD_FINE_DETAIL
    // Fade premultiplied radiance and opacity together into the background.
    float visibility = exp(-cloudDist / 33000.0);
    sky = mix(sky, sky * cloudT + cloud, visibility);
    #else
    float fade = 1.0 - exp(-cloudDist / 64000.0);
    vec3 hazeCol = mix(uSkyHorizon, vec3(luma(uSkyHorizon)), 0.6);
    cloud = mix(cloud, hazeCol * (1.0 - cloudT), fade);
    cloudT = mix(cloudT, 1.0, fade * 0.55);
    sky = sky * cloudT + cloud;
    #endif
  }

  #ifdef CLOUD_FINE_DETAIL
  // Pre-baked volumetric crepuscular light shafts streaming through broken cumulus gaps.
  float shaftWindow =
    smoothstep(0.12, 0.34, uCloudCoverage) *
    (1.0 - smoothstep(0.86, 0.97, uCloudCoverage)) *
    smoothstep(0.03, 0.18, sun.y);
  if (shaftWindow > 0.005 && mu > 0.12 && dir.y > -0.04) {
    float maxReach = min(cloudDist, 18000.0);
    if (maxReach > 650.0) {
      float litAcc = 0.0;
      float occAcc = 0.0;
      float targetH = uCloudBase + uCloudThickness * 0.28;
      for (int s = 0; s < 16; s++) {
        float fs = (float(s) + 0.5) / 16.0;
        float distS = mix(420.0, maxReach, fs * fs);
        vec3 airPos = ro + dir * distS;
        float airAlt = length(airPos) - R_GROUND;
        float toCloud = (targetH - airAlt) / max(sun.y, 0.075);
        if (toCloud > 0.0 && toCloud < 48000.0) {
          float cBody = cloudShape(airPos + sun * toCloud) * uCloudDensity;
          float litRay = exp(-cBody * 6.2);
          float w = 1.0 - fs * 0.45;
          litAcc += litRay * w;
          occAcc += (1.0 - litRay) * w;
        }
      }
      litAcc /= 12.4;
      occAcc /= 12.4;
      // Only emit visible shafts where lit air sits near cloud-shadowed air (crepuscular contrast).
      float beamContrast = clamp(
        litAcc * smoothstep(0.04, 0.38, occAcc + (1.0 - cloudT) * 0.5),
        0.0,
        1.0
      );
      float mieShaft = hgPhase(mu, 0.78) * 1.65;
      float horizonWeight = 1.0 - smoothstep(0.02, 0.62, max(dir.y, 0.0));
      vec3 shaftTint =
        sunTransmittance(ro + vec3(0.0, 600.0, 0.0), sun) * uSunIrradiance;
      sky +=
        shaftTint *
        (beamContrast *
          mieShaft *
          shaftWindow *
          (0.042 + 0.055 * horizonWeight));
    }
  }
  #endif

  // The soft ceiling preserves the sun disc's gradient for bloom and environment lighting.
  sky = max(sky * uIntensity, vec3(0.0));
  sky = sky / (1.0 + sky / uMaxRadiance);
  gl_FragColor = vec4(sky, 1.0);
}

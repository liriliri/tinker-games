uniform sampler2D tCurrent;
uniform sampler2D tHistory;
uniform sampler2D tVelocity;
uniform sampler2D tAO;
uniform sampler2D tNormal;
uniform vec2 uTexel;
uniform float uBlend; // 0 = no history (TAA off)
uniform float uAO; // AO intensity
uniform float uClampScale; // variance clip gamma
uniform vec2 uProjXY; // tan(fov/2) * aspect, tan(fov/2)
uniform float uContactRadius; // metres
uniform float uContactStrength;
uniform float uContactMaxPx;
uniform float uContactFar; // metres; past this the gap is sub-pixel
uniform float uShadowGuard; // how much AO is held back in the deep shadows
uniform float uDither; // per-frame rotation for the contact spiral
uniform mat4 uInvViewProj; // unjittered, this frame
uniform mat4 uPrevVP; // unjittered, last frame
uniform vec3 uCamPos;
varying vec2 vUv;
/*__DEPTH_GLSL__*/
/*__LUMA_GLSL__*/

#ifdef USE_AO
// Reject half-resolution samples across depth discontinuities before interpolation.
float sampleAO(vec2 uv, float depth) {
  vec2 size = vec2(textureSize(tAO, 0));
  vec2 pos = uv * size - 0.5;
  vec2 base = floor(pos);
  vec2 f = fract(pos);
  float total = 0.0;
  float weightSum = 0.0;
  for (int y = 0; y < 2; y++) {
    for (int x = 0; x < 2; x++) {
      vec2 offset = vec2(float(x), float(y));
      vec2 tap = (clamp(base + offset, vec2(0.0), size - 1.0) + 0.5) / size;
      vec2 bilinear = mix(1.0 - f, f, offset);
      float delta = abs(linearDepth(tap) - depth);
      float weight =
        bilinear.x *
        bilinear.y *
        (1.0 - smoothstep(0.015, max(0.06, 0.025 * depth), delta));
      total += texture(tAO, tap).r * weight;
      weightSum += weight;
    }
  }
  return mix(
    1.0,
    total / max(weightSum, 1e-4),
    smoothstep(0.0, 0.08, weightSum)
  );
}
#endif

vec3 viewPos(vec2 uv, float z) {
  return vec3((uv * 2.0 - 1.0) * uProjXY * z, -z);
}

// Project a far point with previous VP so camera rotation moves the sky.
vec2 skyVelocity(vec2 uv) {
  vec4 h = uInvViewProj * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
  vec3 dir = normalize(h.xyz / h.w - uCamPos);
  vec4 p = uPrevVP * vec4(uCamPos + dir * 1.0e5, 1.0);
  return (uv * 2.0 - 1.0 - p.xy / max(abs(p.w), 1e-6) * sign(p.w)) * 0.5;
}

// 8-tap Alchemy AO (McGuire 2011) at ~0.3 m for the floor gap that broad GTAO misses.
float contactAO(vec2 uv, float zC, float dither) {
  float R = uContactRadius;
  float radPx = R / (max(zC, 0.2) * max(uProjXY.y, 1e-4)) * 0.5 / uTexel.y;
  // Cap the screen radius and shrink the world radius with it, or a cockpit
  // camera close to the gloves crushes the whole near field with contact AO.
  if (radPx > uContactMaxPx) {
    R *= uContactMaxPx / radPx;
    radPx = uContactMaxPx;
  }
  if (radPx < 2.0) return 1.0;
  vec3 nV = texture(tNormal, uv).xyz * 2.0 - 1.0;
  if (dot(nV, nV) < 0.1) return 1.0; // sky / cleared g-buffer
  nV = normalize(nV);
  vec3 pC = viewPos(uv, zC);
  float occ = 0.0;
  const float GA = 2.39996323;
  for (int i = 0; i < 8; i++) {
    float t = (float(i) + 0.5) / 8.0;
    float a = (float(i) + dither) * GA;
    vec2 o = vec2(cos(a), sin(a)) * (radPx * sqrt(t)) * uTexel;
    float zS = linearDepth(uv + o);
    vec3 v = viewPos(uv + o, zS) - pC;
    float vv = dot(v, v);
    // World-distance falloff: a far occluder at a near screen offset contributes nothing.
    float fall = clamp(1.0 - vv / (R * R), 0.0, 1.0);
    occ += fall * max(0.0, dot(v, nV) - 0.02 * zC) / (vv + 0.02);
  }
  return clamp(1.0 - uContactStrength * occ * 0.125, 0.0, 1.0);
}

// Tone-mapped-space weighting keeps a single hot pixel from strobing.
vec3 tm(vec3 c) {
  return c / (1.0 + luma(c));
}
vec3 untm(vec3 c) {
  return c / max(1.0 - luma(c), 1e-4);
}

// 5-tap Catmull-Rom history fetch, normalised to avoid darkening edges.
vec3 sampleHistory(vec2 uv) {
  vec2 texSize = 1.0 / uTexel;
  vec2 sp = uv * texSize;
  vec2 tc1 = floor(sp - 0.5) + 0.5;
  vec2 f = sp - tc1;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  vec2 w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2;
  vec2 tc0 = (tc1 - 1.0) * uTexel;
  vec2 tc3 = (tc1 + 2.0) * uTexel;
  vec2 tc12 = (tc1 + w2 / max(w12, vec2(1e-5))) * uTexel;

  float k0 = w12.x * w0.y;
  float k1 = w0.x * w12.y;
  float k2 = w12.x * w12.y;
  float k3 = w3.x * w12.y;
  float k4 = w12.x * w3.y;
  vec3 c =
    texture(tHistory, vec2(tc12.x, tc0.y)).rgb * k0 +
    texture(tHistory, vec2(tc0.x, tc12.y)).rgb * k1 +
    texture(tHistory, vec2(tc12.x, tc12.y)).rgb * k2 +
    texture(tHistory, vec2(tc3.x, tc12.y)).rgb * k3 +
    texture(tHistory, vec2(tc12.x, tc3.y)).rgb * k4;
  return max(c / (k0 + k1 + k2 + k3 + k4), vec3(0.0));
}

void main() {
  vec3 c = texture(tCurrent, vUv).rgb;

  // Fold AO into the neighbourhood too so variance clipping accumulates AO.
  float aoT = 1.0;
  float rawC = rawDepth(vUv);
  float zAO = rawToLinearDepth(rawC);
  #ifdef USE_AO
  if (rawC < 0.999999) aoT = sampleAO(vUv, zAO);
  #endif
  #ifdef USE_CONTACT
  if (zAO < uContactFar) aoT = min(aoT, contactAO(vUv, zAO, uDither));
  #endif

  // Suppress AO on deep shadows to preserve form.
  float aoMul = mix(
    1.0,
    aoT,
    uAO * mix(uShadowGuard, 1.0, smoothstep(0.012, 0.11, luma(c)))
  );
  c *= aoMul;

  if (uBlend <= 0.001) {
    gl_FragColor = vec4(c, 1.0);
    return;
  }

  // Cross dilation picks the closest sample's motion for clean silhouettes.
  vec2 vel = texture(tVelocity, vUv).xy;
  float dBest = rawC;
  vec2 off[4];
  off[0] = vec2(-uTexel.x, -uTexel.y);
  off[1] = vec2(uTexel.x, -uTexel.y);
  off[2] = vec2(-uTexel.x, uTexel.y);
  off[3] = vec2(uTexel.x, uTexel.y);
  for (int i = 0; i < 4; i++) {
    vec2 u = vUv + off[i];
    float d = rawDepth(u);
    if (d < dBest) {
      dBest = d;
      vel = texture(tVelocity, u).xy;
    }
  }

  // Sky pixels are at the cleared far plane and carry no velocity of their own.
  if (dBest >= 0.999999) vel = skyVelocity(vUv);

  vec2 prevUv = vUv - vel;
  if (prevUv.x < 0.0 || prevUv.x > 1.0 || prevUv.y < 0.0 || prevUv.y > 1.0) {
    gl_FragColor = vec4(c, 1.0);
    return;
  }

  vec3 cur = tm(c);
  vec3 m1 = vec3(0.0),
    m2 = vec3(0.0);
  vec3 nmin = vec3(1e9),
    nmax = vec3(-1e9);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec3 s =
        x == 0 && y == 0
          ? cur
          : tm(
            texture(tCurrent, vUv + vec2(float(x), float(y)) * uTexel).rgb *
              aoMul
          );
      m1 += s;
      m2 += s * s;
      nmin = min(nmin, s);
      nmax = max(nmax, s);
    }
  }
  vec3 mu = m1 / 9.0;
  vec3 sigma = sqrt(max(m2 / 9.0 - mu * mu, vec3(0.0)));
  vec3 lo = max(mu - uClampScale * sigma, nmin);
  vec3 hi = min(mu + uClampScale * sigma, nmax);

  vec3 hist = tm(sampleHistory(prevUv));
  vec3 clipped = clamp(hist, lo, hi);
  float rejected = length(hist - clipped);

  // Fast movers keep less history; a rejected sample keeps almost none.
  float speed = length(vel / uTexel);
  float blend = uBlend * (1.0 - clamp(speed * 0.008, 0.0, 0.55));
  blend *= 1.0 - clamp(rejected * 2.5, 0.0, 0.9);

  gl_FragColor = vec4(untm(mix(cur, clipped, blend)), 1.0);
}

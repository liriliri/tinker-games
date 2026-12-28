uniform sampler2D tHistory;
uniform sampler2D tVelocity;
uniform float uBlend; // 0 = no history (TAA off)
uniform float uClampScale; // variance clip gamma
uniform mat4 uInvViewProj; // unjittered, this frame
uniform mat4 uPrevVP; // unjittered, last frame
uniform vec3 uCamPos;

// Project a far point with previous VP so camera rotation moves the sky.
vec2 skyVelocity(vec2 uv) {
  vec4 h = uInvViewProj * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
  vec3 dir = normalize(h.xyz / h.w - uCamPos);
  vec4 p = uPrevVP * vec4(uCamPos + dir * 1.0e5, 1.0);
  return (uv * 2.0 - 1.0 - p.xy / max(abs(p.w), 1e-6) * sign(p.w)) * 0.5;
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

vec3 resolveTAA(vec2 uv, vec3 c, float rawC, float multiplier) {
  if (uBlend <= 0.001) {
    return c;
  }

  // Cross dilation picks the closest sample's motion for clean silhouettes.
  vec2 vel = texture(tVelocity, uv).xy;
  float dBest = rawC;
  vec2 off[4];
  off[0] = vec2(-uTexel.x, -uTexel.y);
  off[1] = vec2(uTexel.x, -uTexel.y);
  off[2] = vec2(-uTexel.x, uTexel.y);
  off[3] = vec2(uTexel.x, uTexel.y);
  for (int i = 0; i < 4; i++) {
    vec2 u = uv + off[i];
    float d = rawDepth(u);
    if (d < dBest) {
      dBest = d;
      vel = texture(tVelocity, u).xy;
    }
  }

  // Sky pixels are at the cleared far plane and carry no velocity of their own.
  if (dBest >= 0.999999) vel = skyVelocity(uv);

  vec2 preuv = uv - vel;
  if (preuv.x < 0.0 || preuv.x > 1.0 || preuv.y < 0.0 || preuv.y > 1.0) {
    return c;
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
            texture(tCurrent, uv + vec2(float(x), float(y)) * uTexel).rgb *
              multiplier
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

  vec3 hist = tm(sampleHistory(preuv));
  vec3 clipped = clamp(hist, lo, hi);
  float rejected = length(hist - clipped);

  // Fast movers keep less history; a rejected sample keeps almost none.
  float speed = length(vel / uTexel);
  float blend = uBlend * (1.0 - clamp(speed * 0.008, 0.0, 0.55));
  blend *= 1.0 - clamp(rejected * 2.5, 0.0, 0.9);

  return untm(mix(cur, clipped, blend));
}

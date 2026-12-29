// Cylinder U wraps once around each limb. Integer circumferential frequencies
// keep both sides of the UV seam identical.
varying vec2 vBarkUv;

float barkHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

vec2 barkGradient(vec2 cell, float period) {
  cell.x = mod(cell.x, period);
  float angle = barkHash(cell) * 6.2831853;
  return vec2(cos(angle), sin(angle));
}

// Periodic Perlin noise for the warp and the finer grain on the plates.
float barkGrain(vec2 uv, vec2 cells) {
  vec2 p = uv * cells;
  vec2 cell = floor(p);
  vec2 f = fract(p);
  vec2 t = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 x = vec2(1.0, 0.0);
  vec2 y = vec2(0.0, 1.0);
  return mix(
    mix(
      dot(barkGradient(cell, cells.x), f),
      dot(barkGradient(cell + x, cells.x), f - x),
      t.x
    ),
    mix(
      dot(barkGradient(cell + y, cells.x), f - y),
      dot(barkGradient(cell + x + y, cells.x), f - x - y),
      t.x
    ),
    t.y
  );
}

#ifndef BARK_ASPEN
// The first two Worley sites approximate the nearest cell boundary. Site
// positions are hashed with wrapped IDs but evaluated in unwrapped cells.
vec2 barkPlates(vec2 uv, vec2 cells) {
  vec2 p = uv * cells;
  vec2 cell = floor(p);
  vec2 f = fract(p);
  vec2 nearestSite = vec2(0.0);
  vec2 nextSite = vec2(0.0);
  float nearest = 1.0e6;
  float next = 1.0e6;
  float tone = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 offset = vec2(float(x), float(y));
      vec2 id = cell + offset;
      id.x = mod(id.x, cells.x);
      vec2 jitter = vec2(barkHash(id), barkHash(id + vec2(17.0, 43.0)));
      vec2 site = offset + mix(vec2(0.17), vec2(0.83), jitter);
      vec2 delta = site - f;
      float d = dot(delta, delta);
      if (d < nearest) {
        next = nearest;
        nextSite = nearestSite;
        nearest = d;
        nearestSite = site;
        tone = barkHash(id + vec2(39.0, 11.0));
      } else if (d < next) {
        next = d;
        nextSite = site;
      }
    }
  }
  float edge =
    (next - nearest) / max(2.0 * length(nextSite - nearestSite), 1.0e-4);
  return vec2(edge, tone);
}
#endif

float barkResolve(vec2 footprint, vec2 cells) {
  return 1.0 -
  smoothstep(0.25, 0.85, max(footprint.x * cells.x, footprint.y * cells.y));
}

vec2 barkSurface(vec2 uv) {
  vec2 footprint = fwidth(uv);
  #ifdef BARK_ASPEN
  vec2 plateCells = vec2(8.0, 20.0);
  vec2 grainCells = vec2(24.0, 48.0);
  #elif defined(BARK_PINE)
  vec2 plateCells = vec2(14.0, 8.0);
  vec2 grainCells = vec2(31.0, 19.0);
  #else
  vec2 plateCells = vec2(20.0, 4.0);
  vec2 grainCells = vec2(43.0, 12.0);
  #endif
  float plateFade = barkResolve(footprint, plateCells);
  if (plateFade <= 0.0) return vec2(0.52, 0.0);

  float warp = barkGrain(uv, vec2(7.0, 3.0));
  vec2 bent = uv + warp * vec2(0.063, 0.085);
  #ifdef BARK_ASPEN
  // Short dark lenticels run across the pale, relatively smooth bark.
  float lenticel = smoothstep(0.19, 0.38, barkGrain(bent, plateCells));
  vec2 bark = vec2(0.67 - lenticel * 0.53, -lenticel * 0.45);
  #else
  vec2 plate = barkPlates(bent, plateCells);
  float pixel = max(footprint.x * plateCells.x, footprint.y * plateCells.y);
  float shoulder = smoothstep(0.012, 0.18 + pixel * 0.28, plate.x);
  float raised = smoothstep(0.0, 0.32, plate.x);
  vec2 bark = vec2(
    mix(0.15, 0.51 + 0.26 * plate.y, shoulder),
    mix(-0.8, (plate.y - 0.45) * 0.38, raised)
  );
  #endif
  float grainFade = barkResolve(footprint, grainCells);
  if (grainFade > 0.0) {
    vec2 grainUv = bent + vec2(0.21, 0.37);
    float grain = barkGrain(grainUv, grainCells) * grainFade;
    float fineFade = barkResolve(footprint, grainCells * 2.0);
    if (fineFade > 0.0) {
      grain += 0.45 * barkGrain(grainUv, grainCells * 2.0) * fineFade;
    }
    bark += grain * vec2(0.26, 0.36);
  }

  return mix(vec2(0.52, 0.0), bark, plateFade);
}

// Perturb the view-space normal from the analytical height field without
// requiring tangent attributes or a normal texture.
vec3 barkNormal(vec3 N, vec3 p, float height) {
  vec3 R1 = cross(dFdy(p), N);
  vec3 R2 = cross(N, dFdx(p));
  float det = dot(dFdx(p), R1);
  vec3 gradient = dFdx(height) * R1 + dFdy(height) * R2;
  return normalize(max(abs(det), 1.0e-12) * N - sign(det) * gradient);
}

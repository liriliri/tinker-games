uniform sampler2D uMap;
uniform vec2 uAtlas; // (cols, rows)
uniform float uFadeIn;
uniform float uFadeOut;
uniform float uOpacity;
uniform float uSpin;

uniform vec3 uSunDir; // VIEW space, fragment -> sun
uniform vec3 uSunColour;
uniform vec3 uAmbColour;
uniform vec3 uGroundColour;

uniform sampler2D uDepth;
uniform vec2 uRes;
uniform float uNear;
uniform float uFar;
uniform float uSoft;
uniform float uSoftOn;

uniform vec3 uFogColour;
uniform float uFogDensity;

uniform sampler2D uScene;
uniform float uRefract;
uniform float uTime;

varying float vLife;
varying vec3 vColour;
varying float vSeed;
varying float vViewZ;
varying float vRadius;
varying float vSizePx;
varying float vLenPx;
varying vec2 vDir;
varying float vAlpha;
varying float vBig;

float viewDepth(float d) {
  // Perspective depth to view-space depth in metres, positive in front of the eye.
  return uNear * uFar / (uFar - (uFar - uNear) * d);
}

void main() {
  if (vLife >= 1.0) discard;

  vec2 pc = gl_PointCoord;
  pc.y = 1.0 - pc.y; // POINTS coords are top-left origin
  vec2 q = pc - 0.5;

  float alpha;
  vec3 albedo = vec3(1.0);
  float thick = 0.0;
  float nz = 0.0;
  // Fraction of this fragment that is filament rather than halo.
  float hotMask = 0.0;

  #ifdef STRETCH
  vec2 p = q * vSizePx;
  float along = dot(p, vDir);
  float across = dot(p, vec2(-vDir.y, vDir.x));
  // One-sided capsule: the head sits at the sprite centre (the particle's true
  // world position) and the tail runs back along -vDir (tail -> head).
  float L = vLenPx;
  float t = clamp(along, -L, 0.0);
  float dist = length(vec2(along - t, across));
  float R = max(0.75, (vSizePx - 2.0 * vLenPx) * 0.5);
  float core = clamp(1.0 - dist / R, 0.0, 1.0);
  float head = clamp(1.0 + along / max(L, 1.0), 0.0, 1.0);
  // Halo radius is a lens property, not a particle one; a 2-3 px core alone is a
  // firefly the bloom prefilter's Karis average discards.
  float glow = exp(-dist / clamp(R * 1.4, 1.15, 3.2));
  alpha =
    pow(core, 1.6) * mix(0.05, 1.0, head * head) +
    glow * 0.2 * mix(0.02, 1.0, head * head);
  // Colour depends on radius as well as age: adding orange at the centre of an
  // already orange ember flattens it into one band.
  hotMask = pow(core, 3.5) * head;
  albedo = vec3(1.0) + vec3(0.35) * pow(core, 8.0) * head;
  nz = sqrt(max(0.0, 1.0 - min(1.0, core)));
  #else
  float ang = vSeed * 6.2831853 + uSpin * vLife * (vSeed - 0.5) * 5.0;
  float ca = cos(ang),
    sa = sin(ang);
  vec2 r = vec2(ca * q.x - sa * q.y, sa * q.x + ca * q.y) + 0.5;
  if (r.x < 0.0 || r.x > 1.0 || r.y < 0.0 || r.y > 1.0) discard;
  float cellIdx = floor(vSeed * uAtlas.x * uAtlas.y * 0.999);
  vec2 cell = vec2(mod(cellIdx, uAtlas.x), floor(cellIdx / uAtlas.x));
  vec2 uv = (cell + r) / uAtlas;
  vec4 tex = texture2D(uMap, uv);
  alpha = tex.a;
  albedo = vec3(1.0);
  thick = tex.r;
  float rr = min(1.0, dot(q * 2.0, q * 2.0));
  nz = sqrt(1.0 - rr);
  #ifdef CHIP
  // A chip is solid: alpha only anti-aliases the silhouette and must not self-shadow like a gas.
  albedo = vec3(0.55 + tex.r * 0.7);
  alpha = smoothstep(0.3, 0.62, alpha);
  thick = 0.1;
  #endif
  #endif

  #ifdef ERODE
  // Erode smoke edges late in life using the FBM noise packed in G/B, keeping young puffs full.
  float erosion = mix(tex.g, tex.b, 0.45);
  float late = smoothstep(0.35, 1.0, vLife);
  float erodeMask = smoothstep(
    late * 0.68,
    late * 0.68 + 0.34,
    erosion * 0.9 + alpha * 0.4
  );
  alpha *= mix(1.0, erodeMask, late);
  #endif

  if (alpha <= 0.0) discard;

  float fade =
    smoothstep(0.0, uFadeIn, vLife) *
    (1.0 - smoothstep(uFadeOut, 1.0, vLife)) *
    vBig;

  #ifdef SOFT
  if (uSoftOn > 0.5) {
    float sceneD = texture2D(uDepth, gl_FragCoord.xy / uRes).x;
    float sceneZ = viewDepth(sceneD);
    float myZ = vViewZ - nz * vRadius;
    float soft = clamp((sceneZ - myZ) / uSoft, 0.0, 1.0);
    fade *= soft * soft * (3.0 - 2.0 * soft);
  }
  #endif

  #ifdef LIT
  vec3 n = vec3(q * 2.0, nz);
  float ndl = dot(n, uSunDir);
  float wrap = max(0.0, ndl * 0.6 + 0.4);
  float trans = pow(max(0.0, -ndl * 0.7 + 0.3), 3.0); // sun through the puff
  float shadow = mix(1.0, 0.3, thick); // dense core self-shadows
  vec3 lit =
    uAmbColour * (0.62 + 0.38 * nz) +
    uGroundColour * (0.3 - 0.22 * nz) +
    uSunColour * wrap * shadow +
    uSunColour * trans * 0.85 * (1.0 - thick * 0.55);
  albedo *= lit;
  #endif

  #ifdef EMBER
  // Titanium burns white-hot then cools through orange to deep red; the exponent
  // holds a chip white-hot for the first ~15% of its life.
  float k = pow(vLife, 0.9 * (0.72 + vSeed * 0.62));
  // Titanium, not magnesium: the birth colour is 7:1 red:blue and 5.4x the bloom
  // threshold, so an additive skid stacks toward white ribbons.
  vec3 hot = vec3(9.0, 4.6, 1.3);
  vec3 mid = vec3(4.4, 1.35, 0.2);
  vec3 cool = vec3(1.5, 0.22, 0.03);
  vec3 body =
    k < 0.45
      ? mix(hot, mid, k / 0.45)
      : mix(mid, cool, (k - 0.45) / 0.55);
  // Titanium leaves the plank at ~3000 K: the filament is nearly white and the
  // orange is the cooler shell plus lens glow.
  float chill = 1.0 - smoothstep(0.06, 0.42, vLife);
  float lum = dot(body, vec3(0.2126, 0.7152, 0.0722));
  vec3 whiteHot = mix(body, vec3(lum), 0.86) * 2.5;
  albedo *= mix(body, whiteHot, hotMask * chill);
  #endif

  #ifdef REFRACT
  // Heat shimmer: offset the framebuffer copy through a scrolling swirl normal in screen space.
  vec2 sub =
    texture2D(
      uMap,
      fract(uv * 1.6 + vec2(uTime * 0.11 + vSeed, uTime * 0.27))
    ).rg -
    0.5;
  float amp = alpha * vAlpha * (1.0 - abs(vLife * 2.0 - 1.0));
  vec2 suv = clamp(gl_FragCoord.xy / uRes + sub * uRefract * amp, 0.002, 0.998);
  vec3 bg = texture2D(uScene, suv).rgb;
  // vAlpha is the composite weight, not just offset amplitude; compositing at
  // the swirl mask's own alpha would replace the background with a shifted copy.
  gl_FragColor = vec4(bg * vColour, alpha * fade * uOpacity * vAlpha);
  return;
  #endif

  float fogF = 1.0 - exp(-vViewZ * vViewZ * uFogDensity * uFogDensity);
  #ifdef ADDITIVE
  fade *= 1.0 - fogF;
  #else
  albedo = mix(albedo, uFogColour, fogF * 0.9);
  #endif

  float a = alpha * fade * uOpacity * vAlpha;
  if (a < 0.0035) discard;
  gl_FragColor = vec4(albedo * vColour, a);
}

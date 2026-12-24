uniform sampler2D tDiffuse;
uniform sampler2D tVelocity;
uniform sampler2D tNeighbour;
uniform vec2 uResolution;
uniform vec2 uTexel;
uniform float uScale; // shutter open fraction of a frame
uniform float uMaxPixelsFrac; // geometry smear ceiling, fraction of frame height
uniform float uNearFactor; // ceiling multiplier inside uGradeNear metres
uniform float uFarFactor; // ceiling multiplier beyond uGradeFar metres
uniform float uGradeNear;
uniform float uGradeFar;
uniform float uRadialMaxFrac; // vanishing-point smear ceiling, fraction of height
uniform float uRadialFarFactor; // deep-field multiplier for that ceiling
uniform float uRadial; // extra edge smear
uniform vec2 uRadialCentre;
uniform float uJitter;
uniform float uEgoVel; // px/frame below which a near pixel counts as locked
uniform float uEgoNear; // metres; only this close can a pixel be the subject
uniform float uDepthGuard; // silhouette test, as a FRACTION of the centre depth
uniform float uSpinMaxPx; // gather ceiling for near, rotation-dominated pixels
uniform float uPreserve; // low-frequency restore, ACROSS the streak only
varying vec2 vUv;
/*__DEPTH_GLSL__*/

#define TAPS 32
const float SOFT_Z = 0.6; // metres of depth "thickness" for the comparison

float coneWeight(float dist, float len) {
  return clamp(1.0 - dist / max(len, 1e-4), 0.0, 1.0);
}
float cylinderWeight(float dist, float len) {
  return 1.0 - smoothstep(0.95 * len, 1.05 * len, dist);
}
float softDepth(float za, float zb) {
  return clamp(1.0 - (za - zb) / SOFT_Z, 0.0, 1.0);
}

// Interleaved gradient noise (Jimenez), dithered per pixel in screen space.
float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

// Silhouette guard: fit a local plane in inverse depth. Inverse depth is linear
// in screen space for any plane, so taps compare against the extrapolated centre
// surface, and the smaller one-sided slope wins at silhouettes.
// Returns ( 1/z, d(1/z)/dx, d(1/z)/dy ) per pixel.
vec3 planeFit(vec2 uv, float zC) {
  float iz = 1.0 / max(zC, 1e-3);
  float ixp = 1.0 / max(linearDepth(uv + vec2(uTexel.x, 0.0)), 1e-3) - iz;
  float ixm = iz - 1.0 / max(linearDepth(uv - vec2(uTexel.x, 0.0)), 1e-3);
  float iyp = 1.0 / max(linearDepth(uv + vec2(0.0, uTexel.y)), 1e-3) - iz;
  float iym = iz - 1.0 / max(linearDepth(uv - vec2(0.0, uTexel.y)), 1e-3);
  return vec3(
    iz,
    abs(ixp) < abs(ixm)
      ? ixp
      : ixm,
    abs(iyp) < abs(iym)
      ? iyp
      : iym
  );
}

// Smear ceiling is depth-graded and relative to frame height (full near, scaled
// by uFarFactor far), so near tarmac can dissolve while the horizon stays
// readable and the limit is resolution independent.
float maxPxAt(float z) {
  float k = mix(uNearFactor, uFarFactor, smoothstep(uGradeNear, uGradeFar, z));
  return uMaxPixelsFrac * uResolution.y * k;
}

vec2 clampVel(vec2 v, float maxPx) {
  vec2 px = v * uResolution;
  float l = length(px);
  if (l > maxPx) px *= maxPx / l;
  return px / uResolution;
}

// Pure screen-space zoom, clamped against its own ceiling so the geometry clamp
// cannot cancel it; magnitude grows with |uv - centre|, so the frame centre stays sharp.
vec2 radialAt(vec2 uv, float z) {
  vec2 toC = uv - uRadialCentre;
  vec2 r = toC * uRadial * smoothstep(0.05, 0.9, length(toC));
  // Forward-translation optical flow falls off as 1/z, so grade the zoom by depth.
  float k = mix(1.0, uRadialFarFactor, smoothstep(uGradeNear, uGradeFar, z));
  return clampVel(r, uRadialMaxFrac * uResolution.y * k);
}

// Ego subject: near AND locked to the camera. It is derived from the velocity
// buffer so postfx needs no scene-graph contract, but rotating wheels are not
// protected because their spin carries real surface velocity.
float egoAt(vec2 uv, float z) {
  float px = length(texture(tVelocity, uv).xy * uResolution);
  float slow = 1.0 - smoothstep(uEgoVel, uEgoVel * 2.5, px);
  float near = 1.0 - smoothstep(uEgoNear, uEgoNear * 1.8, z);
  return slow * near;
}

void main() {
  vec3 centre = texture(tDiffuse, vUv).rgb;
  float zC = linearDepth(vUv);

  // Grade by ego rather than gating on it: a hard test leaves a one-texel rim
  // of full-strength smear round the subject.
  float egoC = egoAt(vUv, zC);
  if (egoC > 0.995) {
    gl_FragColor = vec4(centre, 1.0);
    return;
  }
  float maxC = maxPxAt(zC) * (1.0 - 0.96 * egoC);

  vec2 rawC = texture(tVelocity, vUv).xy * uScale;
  vec2 rawN = texture(tNeighbour, vUv).xy * uScale;

  // A spinning wheel is not a translating object: rotation maps its circle onto
  // itself, so the outline must stay hard. Rotation-dominated pixels gather
  // along their own axis, capped at uSpinMaxPx.
  float lenC0 = length(rawC * uResolution);
  float lenN0 = length(rawN * uResolution);
  float nearW = 1.0 - smoothstep(uEgoNear, uEgoNear * 1.8, zC);
  float agree =
    lenC0 * lenN0 > 1e-3
      ? abs(dot(rawC * uResolution, rawN * uResolution)) / (lenC0 * lenN0)
      : 1.0;
  float spin =
    nearW *
    smoothstep(3.0, 12.0, lenC0) *
    (1.0 - smoothstep(0.45, 0.92, agree));
  maxC = mix(maxC, min(maxC, uSpinMaxPx), spin);

  vec2 rad = radialAt(vUv, zC) * (1.0 - egoC);
  vec2 vn = clampVel(rawN, maxC) + rad;
  float lenN = length(vn * uResolution);

  vec2 vc = clampVel(rawC, maxC) + rad;
  float lenC = length(vc * uResolution);
  if (lenN < 1.2 && lenC < 1.2) {
    gl_FragColor = vec4(centre, 1.0);
    return;
  }
  if (lenC < 0.5) {
    vc = vn * (0.5 / max(lenN, 1e-4));
    lenC = 0.5;
  }

  // Tile motion is only trusted where the pixel is not rotating.
  vec2 vAlt = mix(vn, vc, spin);

  // Per-pixel dither turns the hard steps of an evenly spaced 32-tap gather into
  // grain the temporal filter removes; a per-frame constant would leave ghost lines.
  float jitter =
    ign(gl_FragCoord.xy + vec2(uJitter * 37.0, uJitter * 17.0)) - 0.5;

  vec3 fit = planeFit(vUv, zC);

  vec3 sum = centre * (1.0 / max(lenC, 1.0));
  float wsum = 1.0 / max(lenC, 1.0);

  // Tap count follows streak length: ghost banding appears when spacing exceeds
  // ~1 px, so long streaks get all 32 taps and short ones as few as 8.
  int taps = int(clamp(max(lenN, lenC) * 1.1, 8.0, float(TAPS)));
  float invT = 1.0 / float(taps + 1);

  for (int i = 0; i < TAPS; i++) {
    if (i >= taps) break;
    float t = mix(-1.0, 1.0, (float(i) + jitter + 1.0) * invT);
    vec2 v = i % 2 == 0 ? vAlt : vc;
    vec2 suv = vUv + v * t * 0.5;
    float zS = linearDepth(suv);
    vec2 vS =
      clampVel(texture(tVelocity, suv).xy * uScale, maxPxAt(zS)) +
      radialAt(suv, zS);
    float lenS = length(vS * uResolution);
    float dist = abs(t) * 0.5 * length(v * uResolution);

    // Predicted depth of our own surface at this tap.
    vec2 oPx = (suv - vUv) * uResolution;
    float zPred = 1.0 / max(fit.x + fit.y * oPx.x + fit.z * oPx.y, 1e-5);
    float rel = (zS - zPred) / max(zC, 1.0); // +ve: the tap is BEHIND our surface

    // same: tap lies on our surface; ahead: tap is a separate object in front of it.
    float same = 1.0 - smoothstep(uDepthGuard, uDepthGuard * 2.4, abs(rel));
    float ahead = smoothstep(uDepthGuard * 1.6, uDepthGuard * 4.0, -rel);

    // McGuire 2012: softDepth(a, b) is ~1 when a is closer than b, so weight the
    // in-front term by the sample's velocity and the behind term by ours; both
    // are plane-fit gated so only genuine occluders smear onto us.
    float behind = softDepth(zC, zS) * same;
    float w =
      ahead * coneWeight(dist, lenS) +
      behind * coneWeight(dist, lenC) +
      cylinderWeight(dist, lenS) *
        cylinderWeight(dist, lenC) *
        2.0 *
        max(same, ahead);

    sum += texture(tDiffuse, suv).rgb * w;
    wsum += w;
  }
  vec3 blurred = sum / max(wsum, 1e-4);

  // Motion blur is a 1-D integral along velocity; the gather leaks across it, so
  // fold back a low-frequency estimate sampled only along the streak to restore
  // across-streak detail without softening the streak direction.
  vec2 dPx = vc * uResolution;
  float dLen = length(dPx);
  vec2 stepUv = (dLen > 1e-4 ? dPx / dLen : vec2(1.0, 0.0)) * uTexel;
  vec3 lowF =
    (texture(tDiffuse, vUv + stepUv * 1.5).rgb +
      texture(tDiffuse, vUv - stepUv * 1.5).rgb +
      texture(tDiffuse, vUv + stepUv * 4.0).rgb +
      texture(tDiffuse, vUv - stepUv * 4.0).rgb) *
    0.25;
  // Rotating surfaces restore more: tread bands and sidewall arcs run across the
  // circumferential streak.
  float keep =
    mix(uPreserve, min(uPreserve * 2.1, 0.5), spin) *
    (1.0 - egoC) *
    smoothstep(2.0, 9.0, lenC);

  gl_FragColor = vec4(mix(blurred, lowF, keep), 1.0);
}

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

#define TAPS 20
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

// Inverse-depth plane fit: (1/z, d(1/z)/dx, d(1/z)/dy) per pixel.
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

float maxPxAt(float depthGrade) {
  return uMaxPixelsFrac *
  uResolution.y *
  mix(uNearFactor, uFarFactor, depthGrade);
}

vec2 clampVel(vec2 v, float maxPx) {
  vec2 px = v * uResolution;
  float l = length(px);
  if (l > maxPx) px *= maxPx / l;
  return px / uResolution;
}

// Screen-space radial zoom with its own ceiling, graded by depth.
vec2 radialAt(vec2 uv, float depthGrade) {
  if (uRadial == 0.0) return vec2(0.0);
  vec2 toC = uv - uRadialCentre;
  vec2 r = toC * uRadial * smoothstep(0.05, 0.9, length(toC));
  // Forward-translation optical flow falls off as 1/z, so grade the zoom by depth.
  float k = mix(1.0, uRadialFarFactor, depthGrade);
  return clampVel(r, uRadialMaxFrac * uResolution.y * k);
}

// Near pixels locked to the camera (ego subject); spinning wheels stay unprotected.
float egoAt(vec2 vel, float z) {
  float px = length(vel * uResolution);
  float slow = 1.0 - smoothstep(uEgoVel, uEgoVel * 2.5, px);
  float near = 1.0 - smoothstep(uEgoNear, uEgoNear * 1.8, z);
  return slow * near;
}

void main() {
  vec3 centre = texture(tDiffuse, vUv).rgb;
  float zC = linearDepth(vUv);
  vec2 velC = texture(tVelocity, vUv).xy;

  // Grade by ego rather than gating on it: a hard test leaves a one-texel rim
  // of full-strength smear round the subject.
  float egoC = egoAt(velC, zC);
  if (egoC > 0.995) {
    gl_FragColor = vec4(centre, 1.0);
    return;
  }
  float gradeC = smoothstep(uGradeNear, uGradeFar, zC);
  float maxC = maxPxAt(gradeC) * (1.0 - 0.96 * egoC);

  vec2 rawC = velC * uScale;
  vec2 rawN = texture(tNeighbour, vUv).xy * uScale;

  // Spinning wheels map onto themselves; cap gather along their own axis.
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

  vec2 rad = radialAt(vUv, gradeC) * (1.0 - egoC);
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
  float lenAlt = length(vAlt * uResolution);

  // Vary sample positions across pixels to avoid coherent bands on long streaks.
  float jitter =
    ign(gl_FragCoord.xy + vec2(uJitter * 37.0, uJitter * 17.0)) - 0.5;

  vec3 fit = planeFit(vUv, zC);

  vec3 sum = centre * (1.0 / max(lenC, 1.0));
  float wsum = 1.0 / max(lenC, 1.0);

  // Short streaks need fewer samples. Keep the count even to balance the two axes.
  int taps =
    2 * int(clamp(ceil(max(lenAlt, lenC) * 0.5), 2.0, float(TAPS / 2)));
  float invT = 1.0 / float(taps + 1);

  for (int i = 0; i < TAPS; i++) {
    if (i >= taps) break;
    float t = 2.0 * (float(i) + jitter + 1.0) * invT - 1.0;
    bool useAlt = i % 2 == 0;
    vec2 v = useAlt ? vAlt : vc;
    float vLen = useAlt ? lenAlt : lenC;
    vec2 suv = vUv + v * t * 0.5;
    float zS = linearDepth(suv);
    float dist = abs(t) * 0.5 * vLen;

    // Predicted depth of our own surface at this tap.
    vec2 oPx = (suv - vUv) * uResolution;
    float zPred = 1.0 / max(fit.x + fit.y * oPx.x + fit.z * oPx.y, 1e-5);
    float rel = (zS - zPred) / max(zC, 1.0); // +ve: the tap is BEHIND our surface

    // same: tap lies on our surface; ahead: tap is a separate object in front of it.
    float same = 1.0 - smoothstep(uDepthGuard, uDepthGuard * 2.4, abs(rel));
    float ahead = smoothstep(uDepthGuard * 1.6, uDepthGuard * 4.0, -rel);

    if (max(same, ahead) == 0.0) continue;
    float gradeS = smoothstep(uGradeNear, uGradeFar, zS);
    vec2 vS =
      clampVel(texture(tVelocity, suv).xy * uScale, maxPxAt(gradeS)) +
      radialAt(suv, gradeS);
    float lenS = length(vS * uResolution);

    // McGuire 2012 depth-gated gather weights.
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

  // Rotating surfaces restore more: tread bands and sidewall arcs run across the
  // circumferential streak.
  float keep =
    mix(uPreserve, min(uPreserve * 2.1, 0.5), spin) *
    (1.0 - egoC) *
    smoothstep(2.0, 9.0, lenC);

  if (keep <= 0.0) {
    gl_FragColor = vec4(blurred, 1.0);
    return;
  }

  // Fold back along-streak low-pass to restore across-streak detail.
  vec2 dPx = vc * uResolution;
  float dLen = length(dPx);
  vec2 stepUv = (dLen > 1e-4 ? dPx / dLen : vec2(1.0, 0.0)) * uTexel;
  vec3 lowF =
    (texture(tDiffuse, vUv + stepUv * 1.5).rgb +
      texture(tDiffuse, vUv - stepUv * 1.5).rgb +
      texture(tDiffuse, vUv + stepUv * 4.0).rgb +
      texture(tDiffuse, vUv - stepUv * 4.0).rgb) *
    0.25;

  gl_FragColor = vec4(mix(blurred, lowF, keep), 1.0);
}

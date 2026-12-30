attribute vec4 aSeed;
uniform vec3 uCentre;
uniform vec3 uDrift;
uniform vec3 uWind;
uniform vec3 uEyeSpeed;
uniform vec2 uPixel;
uniform float uGroundY;
uniform float uDensity;
varying vec4 vTaper;

void main() {
  bool nearLayer = gl_InstanceID < RAIN_NEAR_COUNT;
  vec3 span = nearLayer ? vec3(4.3, 3.67, 4.55) : vec3(28.0, 22.0, 28.0);
  vec3 mid = nearLayer ? mix(cameraPosition, uCentre, 0.19) : uCentre;
  float mass = aSeed.w * aSeed.w;
  float terminal = 4.4 + 4.8 * aSeed.w;
  vec3 carry = vec3(uDrift.x, uDrift.y * terminal, uDrift.z);
  vec3 local = fract(aSeed.xyz + (carry - mid) / span + 0.5) - 0.5;
  vec3 world = mid + span * local;
  vec3 eye = (viewMatrix * vec4(world, 1.0)).xyz;
  float depth = -eye.z;
  float dist = length(eye);
  float farFade =
    1.0 -
    smoothstep(0.407, 0.5, max(max(abs(local.x), abs(local.z)), abs(local.y)));
  float heightAboveGround = world.y - uGroundY;

  float speed = length(uEyeSpeed);
  float rush = clamp(speed / 65.0, 0.0, 1.0);
  float nearZ = mix(0.26, 1.66 + aSeed.z * 0.65, rush);
  if (
    depth < 0.12 ||
    heightAboveGround < -0.1 ||
    dist < nearZ ||
    dist > 26.0 ||
    farFade < 0.001
  ) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vTaper = vec4(0.0);
    return;
  }

  vec3 fall = mat3(viewMatrix) * vec3(uWind.x, -terminal, uWind.z);
  vec3 sweep = mat3(viewMatrix) * uEyeSpeed;
  float farFocus = smoothstep(2.2, 8.8, depth);
  float exposureTime = mix(0.003, 0.01, mass);
  float shutter =
    exposureTime *
    mix(1.0, 0.75, rush) *
    (0.83 + 0.34 * fract(aSeed.x * 67.91));
  float sweepLimit = terminal * mix(1.08, 0.5, farFocus);
  float tracking =
    sweepLimit * inversesqrt(sweepLimit * sweepLimit + dot(sweep, sweep));
  vec3 travel =
    (fall - sweep * mix(1.0, tracking, smoothstep(0.0, 0.24, rush))) * shutter;

  // Energy-conserving angular shutter limit (matches f1-rain-race car-material.js).
  vec2 arc = (travel.xy + eye.xy * (travel.z / depth)) / depth;
  float arcLimit =
    0.006 + 0.011 * mass + 0.003 * (1.0 - smoothstep(2.6, 7.8, depth));
  float response = inversesqrt(1.0 + dot(arc, arc) / (arcLimit * arcLimit));
  travel *= response;

  vec4 a = projectionMatrix * vec4(eye - 0.5 * travel, 1.0);
  vec4 b = projectionMatrix * vec4(eye + 0.5 * travel, 1.0);
  vec2 dir = (b.xy / max(0.12, b.w) - a.xy / max(0.12, a.w)) * uPixel;
  vec2 edge = vec2(-dir.y, dir.x) * inversesqrt(0.0001 + dot(dir, dir));

  // Optical sub-pixel footprint with energy conservation so drops stay delicate and filmic.
  float focal = projectionMatrix[1][1] * uPixel.y * 0.5;
  float radius = clamp(
    focal * (0.00028 + 0.00053 * mass) / max(0.9, depth),
    0.11,
    2.0
  );
  float halfW = max(1.15, 0.95 + radius);
  vec4 clip = mix(a, b, 0.5 + position.y);
  clip.xy += position.x * 2.0 * 2.0 * halfW * edge * clip.w / uPixel;

  float shine = fract(aSeed.z * 507.37);
  float scatter = (0.46 + 0.54 * mass) * (0.39 + 0.61 * shine);
  float volume =
    (1.0 - smoothstep(12.0, 26.0, dist)) * smoothstep(nearZ, nearZ + 1.4, dist);
  float groundFade = smoothstep(-0.1, 0.18, heightAboveGround);
  float energy =
    (nearLayer
      ? 0.85
      : 1.0) *
    uDensity *
    scatter *
    volume *
    (0.32 + radius) /
    halfW;
  energy *= mix(1.0, (0.79 + 0.21 * response) * (1.04 + 0.43 * farFocus), rush);
  vTaper = vec4(position.xy * 2.0, energy * groundFade * farFade, shine);
  gl_Position = vTaper.z < 0.0006 ? vec4(2.0, 2.0, 2.0, 1.0) : clip;
}

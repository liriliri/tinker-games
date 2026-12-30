varying vec2 offset;
varying vec2 travel;
varying vec2 lampAxis;
varying float intensity;
varying float haze;

void main() {
  mat4 car = modelViewMatrix * instanceMatrix;
  vec3 source = car[3].xyz;
  vec3 rear = car[2].xyz;
  if (source.z >= -0.05) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  // The individual LEDs already bloom. Build up atmospheric scatter with
  // the length of the wet air column between the lens and the lamp.
  float range = length(source);
  haze = 1.0 - exp(-0.12 * max(0.0, range - 1.0));
  float facing = dot(normalize(-source), rear);
  float speed = instanceColor.r;
  float wing = instanceColor.g;
  intensity = smoothstep(0.01, 0.42, facing) * mix(1.0, 0.64, wing);
  // Project a short exposure along the car's wake, including perspective
  // spread in a straight chase shot. Limit it near the camera.
  float lengthM = min(
    speed * smoothstep(22.0, 65.0, speed) * 0.013 * haze,
    -source.z * 0.28
  );
  float radius = mix(0.26, 0.21, wing) + max(0.0, -source.z) * 0.002;
  vec3 end = source + rear * lengthM;
  travel = (end.xy * source.z / min(-0.05, end.z) - source.xy) / radius;
  // Spread the glow along the projected LED array, especially on the wing.
  vec3 up = car[1].xyz;
  lampAxis =
    (up.xy - source.xy * up.z / source.z) * mix(0.045, 0.094, wing) / radius;

  offset =
    position.xy * (2.0 + 2.0 * abs(lampAxis) + abs(travel)) + travel * 0.5;
  vec2 shift = offset * radius;
  gl_Position = projectionMatrix * vec4(source + vec3(shift, 0.0), 1.0);
  // Keep the billboard footprint but evaluate depth on the tilted lamp plane.
  // Reciprocal depth is affine across the projected plane. This keeps the
  // upper LEDs in front of their bezel without disabling scene occlusion.
  float plane = min(dot(source, rear), -0.01);
  gl_Position.z += projectionMatrix[3][2] * dot(shift, rear.xy) / plane;
}

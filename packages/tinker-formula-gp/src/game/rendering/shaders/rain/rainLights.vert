varying vec2 offset;
varying vec2 travel;
varying float intensity;

void main() {
  mat4 car = modelViewMatrix * instanceMatrix;
  vec3 source = car[3].xyz;
  vec3 rear = car[2].xyz;
  float facing = dot(normalize(-source), rear);
  float speed = instanceColor.r;
  float wing = instanceColor.g;
  intensity = smoothstep(0.01, 0.42, facing) * mix(1.0, 0.64, wing);
  // Project a short exposure along the car's wake, including perspective
  // spread in a straight chase shot. Limit it near the camera.
  float lengthM = min(
    speed * smoothstep(22.0, 65.0, speed) * 0.013,
    -source.z * 0.28
  );
  float radius = mix(0.26, 0.21, wing) + max(0.0, -source.z) * 0.002;
  vec3 end = source + rear * lengthM;
  travel = (end.xy * source.z / min(-0.05, end.z) - source.xy) / radius;
  offset = position.xy * (2.0 + abs(travel)) + travel * 0.5;
  source.xy += offset * radius;
  gl_Position = projectionMatrix * vec4(source, 1.0);
}

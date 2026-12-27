uniform sampler2D tScene;
uniform sampler2D tDepth;
uniform sampler2D tNormal;
uniform sampler2D tVelocity;
uniform mat4 uProjection;
uniform mat4 uInverseProjection;
uniform vec2 uClip;
in vec2 vUv;
layout(location = 0) out vec4 reflection;
layout(location = 1) out vec4 hitMotion;

float viewDepth(float depth) {
  return uClip.x * uClip.y / mix(uClip.y, uClip.x, depth);
}

vec2 screenUv(vec3 p) {
  vec4 clip = uProjection * vec4(p, 1.0);
  return clip.xy / clip.w * 0.5 + 0.5;
}

float edgeDistance(vec2 uv) {
  vec2 edge = min(uv, 1.0 - uv);
  return min(edge.x, edge.y);
}

float screenExit(vec2 start, vec2 delta) {
  vec2 boundary = step(vec2(0.0), delta);
  vec2 scale = abs(boundary - start) / max(abs(delta), vec2(1e-5));
  return min(1.0, min(scale.x, scale.y));
}

void main() {
  reflection = vec4(0.0);
  hitMotion = vec4(0.0);
  vec4 surface = texture(tNormal, vUv);
  float puddle = clamp((surface.a - 0.75) * 4.0, 0.0, 1.0);
  if (puddle < 0.035) return;

  float depth = texture(tDepth, vUv).r;
  float distanceToRoad = viewDepth(depth);
  if (distanceToRoad > 105.0) return;
  vec4 h = uInverseProjection * vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  vec3 position = h.xyz / h.w;
  vec3 normal = normalize(surface.xyz * 2.0 - 1.0);
  vec3 incident = normalize(position);
  float facing = clamp(dot(-incident, normal), 0.0, 1.0);
  if (facing > 0.82) return;
  vec3 ray = reflect(incident, normal);
  vec3 start = position + normal * 0.055;
  float limit = ray.z > 0.0 ? min(58.0, (-uClip.x - start.z) / ray.z) : 58.0;
  if (limit < 0.25) return;

  // Space samples in screen coordinates. World-space stepping can skip a
  // whole narrow wall in one step when the ray passes close to the camera.
  const float startDistance = 0.12;
  vec3 startPoint = start + ray * startDistance;
  vec3 endPoint = start + ray * limit;
  vec2 startUv = screenUv(startPoint);
  if (edgeDistance(startUv) <= 0.0) return;
  vec2 screenRay = screenUv(endPoint) - startUv;
  float endFraction = screenExit(startUv, screenRay) * 0.997;
  float firstDepth = -startPoint.z;
  float lastDepth = -endPoint.z;
  float low = startDistance;
  for (int stepIndex = 1; stepIndex <= 28; stepIndex++) {
    float f = endFraction * float(stepIndex) / 28.0;
    float worldFraction = f * firstDepth / mix(lastDepth, firstDepth, f);
    float high = mix(startDistance, limit, worldFraction);
    vec3 samplePosition = start + ray * high;
    vec2 uv = startUv + screenRay * f;
    float sceneDepth = viewDepth(texture(tDepth, uv).r);
    if (-samplePosition.z < sceneDepth) {
      low = high;
      continue;
    }

    for (int refine = 0; refine < 5; refine++) {
      float mid = (low + high) * 0.5;
      vec3 probe = start + ray * mid;
      float hitDepth = viewDepth(texture(tDepth, screenUv(probe)).r);
      if (-probe.z >= hitDepth) high = mid;
      else low = mid;
    }
    vec3 hit = start + ray * high;
    vec2 hitUv = screenUv(hit);
    float hitDepth = viewDepth(texture(tDepth, hitUv).r);
    float thickness = min(0.6, 0.18 + hitDepth * 0.009);
    float separation = -hit.z - hitDepth;
    vec4 hitSurface = texture(tNormal, hitUv);
    if (
      high < 0.17 ||
      separation > thickness ||
      hitSurface.a < 0.25 ||
      hitSurface.a > 0.7
    )
      return;

    // A camera-visible surface can still be back-facing to the reflection ray.
    // Downweight those hits and isolated samples on depth discontinuities.
    vec3 hitNormal = normalize(hitSurface.xyz * 2.0 - 1.0);
    float faceConfidence = smoothstep(-0.1, 0.22, -dot(hitNormal, ray));
    if (faceConfidence < 0.001) return;
    vec2 pixel = 1.0 / vec2(textureSize(tDepth, 0));
    vec2 rayPixels = screenRay / pixel;
    vec2 crossRay = normalize(vec2(-rayPixels.y, rayPixels.x) + vec2(1e-5));
    float depthLeft = viewDepth(texture(tDepth, hitUv - crossRay * pixel).r);
    float depthRight = viewDepth(texture(tDepth, hitUv + crossRay * pixel).r);
    float edgeGap = max(abs(depthLeft - hitDepth), abs(depthRight - hitDepth));
    float edgeConfidence = mix(
      1.0,
      0.35,
      smoothstep(thickness, 2.5 * thickness, edgeGap)
    );

    float fresnel = 0.035 + 0.965 * pow(1.0 - facing, 4.0);
    float confidence = smoothstep(
      0.008,
      0.12,
      min(edgeDistance(hitUv), edgeDistance(vUv))
    );
    confidence *= 1.0 - smoothstep(55.0, 105.0, distanceToRoad);
    confidence *= 1.0 - smoothstep(34.0, 58.0, high);
    confidence *= 1.0 - smoothstep(thickness * 0.35, thickness, separation);
    confidence *= faceConfidence * edgeConfidence;
    float weight = clamp(fresnel * confidence, 0.0, 0.5);
    vec3 reflected = clamp(texture(tScene, hitUv).rgb, vec3(0.0), vec3(12.0));
    // Roll off bright lettering and lamps across all colour channels together.
    float peak = max(reflected.r, max(reflected.g, reflected.b));
    reflected /= 1.0 + 0.22 * max(0.0, peak - 0.45);
    reflection = vec4(reflected * weight, weight);
    hitMotion = vec4(texture(tVelocity, hitUv).xy, 0.0, 1.0);
    return;
  }
}

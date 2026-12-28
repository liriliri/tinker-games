uniform sampler2D tScene;
uniform sampler2D tReflection;
uniform sampler2D tMirrorDepth;
uniform vec4 uMirrorInverseDepth;
uniform sampler2D tDepth;
uniform sampler2D tNormal;
uniform mat4 uInverseProjection;
uniform mat4 uMirror;
uniform vec4 uPlane;
varying vec2 vUv;

// Blend projected displacements, not raw depths. A single tap can alternate
// between a barrier and the sky as the camera moves past its silhouette.
float parallax(vec2 pixel, vec2 size, float originW) {
  vec2 tap = clamp(pixel, vec2(0.0), size - 1.0);
  float z = texelFetch(tMirrorDepth, ivec2(tap), 0).r;
  vec4 ndc = vec4((tap + 0.5) / size, z, 1.0) * 2.0 - 1.0;
  float invW = dot(uMirrorInverseDepth, ndc);
  return z >= 1.0 ? 1.0 : clamp(1.0 - originW * invW, 0.0, 1.0);
}

void main() {
  vec4 scene = texture2D(tScene, vUv);
  gl_FragColor = scene;
  vec4 surface = texture2D(tNormal, vUv);
  if (surface.a < 0.506) return;
  bool ground = surface.a < 0.74;
  float pool = ground ? clamp((surface.a - 0.5) / 0.21, 0.0, 1.0)
                      : smoothstep(0.75, 1.0, surface.a);
  float depth = texture2D(tDepth, vUv).r;
  vec4 h = uInverseProjection * vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  vec3 p = h.xyz / h.w;
  float dist = length(p);
  float delta = dot(uPlane, vec4(p, 1.0));
  // The shoulders drain away from the crown and sit below the road plane.
  float fade = (1.0 - smoothstep(0.12, ground ? 1.55 : 0.95, abs(delta)))
             * (1.0 - smoothstep(48.0, 112.0, dist));
  // A subpixel strip of road between the barrier and its reflection can
  // pick up sky or signage as the silhouette moves over the pixel grid.
  // Feather the first two rows on the ground side of the contact.
  vec2 dy = vec2(0.0, 1.0 / float(textureSize(tNormal, 0).y));
  float contact = smoothstep(0.5, 0.52, texture2D(tNormal, vUv + dy).a)
                + smoothstep(0.5, 0.52, texture2D(tNormal, vUv + 2.0 * dy).a);
  fade *= contact * 0.5;
  if (fade <= 0.001) return;

  // Project from the actual puddle, then intersect its reflected ray with
  // the mirror depth. Use the oblique projection directly, since near/far
  // linearization is invalid for a tilted clipping plane.
  vec3 n = normalize(surface.xyz * 2.0 - 1.0);
  vec4 origin = uMirror * vec4(p, 1.0);
  if (origin.w <= 0.0) return;
  vec4 ray = uMirror * vec4(reflect(p / dist, n), 0.0);
  vec2 uv = origin.xy / origin.w * 0.5 + 0.5;
  if (ray.w <= 0.001) return;
  vec2 size = vec2(textureSize(tMirrorDepth, 0));
  vec2 pixel = uv * size - 0.5;
  vec2 base = floor(pixel);
  vec2 f = fract(pixel);
  float a = parallax(base, size, origin.w);
  float b = parallax(base + vec2(1, 0), size, origin.w);
  float c = parallax(base + vec2(0, 1), size, origin.w);
  float d = parallax(base + vec2(1), size, origin.w);
  // Bias the bilinear filter toward foreground depths at silhouettes.
  // Keep zero-weight taps out of both displacement and blur as the grid moves.
  vec4 taps = vec4(a, b, c, d);
  vec4 weights = vec4(1.0 - f.x, f.x, 1.0 - f.x, f.x)
               * vec4(1.0 - f.y, 1.0 - f.y, f.y, f.y);
  float mean = dot(weights, taps);
  vec4 deviation = taps - mean;
  float variance = dot(weights, deviation * deviation);
  float silhouette = smoothstep(0.0016, 0.04, variance);
  weights /= 1.0 + 8.0 * taps;
  float shift = dot(weights, taps) / dot(weights, vec4(1.0));
  vec2 farUv = ray.xy / ray.w * 0.5 + 0.5;
  // Keep planar placement stable at depth discontinuities. The normal-based
  // offset still provides ripples where the reflected surface is coherent.
  uv = mix(uv, farUv, shift * mix(0.75, 0.2, silhouette));
  vec2 edge = min(uv, 1.0 - uv);
  fade *= smoothstep(0.0, 0.035, min(edge.x, edge.y));
  float lod = mix(2.65, 0.48, pool) + smoothstep(12.0, 65.0, dist);
  if (ground) lod = mix(3.2, 1.25, pool) + smoothstep(8.0, 40.0, dist);
  // Filter unresolved silhouettes before they can turn into isolated coloured taps.
  lod = max(lod, 0.8 + 1.2 * silhouette);
  vec3 reflected = textureLod(tReflection, uv, lod).rgb;
  reflected /= 1.0 + 0.17 * dot(reflected, vec3(0.213, 0.715, 0.072));
  float grazing = 1.0 - clamp(dot(-p / dist, uPlane.xyz), 0.0, 1.0);
  float weight = mix(0.12, 0.76, pool) * (0.14 + 0.86 * pow(grazing, 3.55));
  if (ground) {
    float incidence = 1.0 - clamp(dot(-p / dist, n), 0.0, 1.0);
    weight = pool * (0.15 + 0.33 * pow(incidence, 3.55));
    reflected /= 1.0 + 0.85 * max(reflected.r, max(reflected.g, reflected.b));
    // Rough pools scatter some overhead light even under a dark silhouette.
    vec3 sky = textureLod(tReflection, vec2(uv.x, 0.09), 4.0).rgb;
    reflected = mix(reflected, min(sky, vec3(0.45)), 0.18);
    scene.rgb *= 1.0 - 0.18 * pool;
  }
  gl_FragColor.rgb = mix(scene.rgb, reflected, fade * weight);
}

uniform sampler2D tScene;
uniform sampler2D tReflection;
uniform sampler2D tDepth;
uniform sampler2D tNormal;
uniform mat4 uInverseProjection;
uniform mat4 uMirror;
uniform vec4 uPlane;
varying vec2 vUv;

void main() {
  vec4 scene = texture2D(tScene, vUv);
  gl_FragColor = scene;
  vec4 surface = texture2D(tNormal, vUv);
  if (surface.a < 0.74) return;
  float pool = smoothstep(0.75, 1.0, surface.a);
  float depth = texture2D(tDepth, vUv).r;
  vec4 h = uInverseProjection * vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  vec3 p = h.xyz / h.w;
  float dist = length(p);
  float delta = dot(uPlane, vec4(p, 1.0));
  float fade = (1.0 - smoothstep(0.12, 0.95, abs(delta)))
             * (1.0 - smoothstep(48.0, 112.0, dist));
  if (fade <= 0.001) return;

  vec4 mirror = uMirror * vec4(p - uPlane.xyz * delta, 1.0);
  if (mirror.w <= 0.0) return;
  vec2 uv = mirror.xy / mirror.w * 0.5 + 0.5;
  vec3 tilt = normalize(surface.xyz * 2.0 - 1.0) - uPlane.xyz;
  uv += vec2(-tilt.x, tilt.y - tilt.z * 0.68) * 0.085 * pool;
  vec2 edge = min(uv, 1.0 - uv);
  fade *= smoothstep(0.0, 0.035, min(edge.x, edge.y));
  float lod = mix(2.65, 0.48, pool) + smoothstep(12.0, 65.0, dist);
  vec3 reflected = textureLod(tReflection, uv, lod).rgb;
  reflected /= 1.0 + 0.17 * dot(reflected, vec3(0.213, 0.715, 0.072));
  float grazing = 1.0 - clamp(dot(-p / dist, uPlane.xyz), 0.0, 1.0);
  float weight = mix(0.12, 0.76, pool) * (0.14 + 0.86 * pow(grazing, 3.55));
  gl_FragColor.rgb = mix(scene.rgb, reflected, fade * weight);
}

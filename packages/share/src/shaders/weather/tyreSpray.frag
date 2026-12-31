uniform sampler2D uFilm;
varying vec2 vLocalUV;
varying vec2 vNoiseUV;
varying vec3 vCloud;

void main() {
  float radial = max(0.0, 1.0 - dot(vLocalUV, vLocalUV));
  if (radial <= 0.0 || vCloud.x < 0.002) discard;
  if (vCloud.z < 0.0) {
    gl_FragColor = vec4(vec3(0.44, 0.56, 0.64), radial * vCloud.x);
    return;
  }
  vec3 n = texture2D(uFilm, vNoiseUV).rgb;
  float lobe = texture2D(uFilm, vNoiseUV * 1.65 + vec2(0.22, 0.51)).r;
  float density = 0.25 + 0.95 * n.r + 0.22 * n.g + 0.32 * lobe;
  float weight = min(0.32, vCloud.x * radial * radial * density * 0.72);
  if (weight < 0.003) discard;
  vec3 base =
    vec3(0.23, 0.28, 0.32) *
    (0.76 + 0.24 * n.r + 0.11 * vLocalUV.y + 0.095 * lobe);
  gl_FragColor = vec4(base, weight);
}

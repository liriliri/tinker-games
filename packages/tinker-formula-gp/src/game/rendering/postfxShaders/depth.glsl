uniform sampler2D tDepth;
uniform float uNear;
uniform float uFar;
float rawDepth(vec2 uv) {
  return texture(tDepth, uv).x;
}
float linearDepth(vec2 uv) {
  float d = texture(tDepth, uv).x * 2.0 - 1.0;
  return 2.0 * uNear * uFar / (uFar + uNear - d * (uFar - uNear));
}

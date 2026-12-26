uniform sampler2D tDepth;
uniform float uNear;
uniform float uFar;
float rawDepth(vec2 uv) {
  return texture(tDepth, uv).x;
}
float rawToLinearDepth(float d) {
  return uNear * uFar / (uFar - (uFar - uNear) * d);
}
float linearDepth(vec2 uv) {
  return rawToLinearDepth(texture(tDepth, uv).x);
}

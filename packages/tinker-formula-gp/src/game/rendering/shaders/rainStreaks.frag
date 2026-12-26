varying vec4 vTaper;

void main() {
  float side = 1.0 - smoothstep(0.025, 1.0, abs(vTaper.x));
  float lengthwise =
    (1.0 - smoothstep(0.54, 1.0, abs(vTaper.y))) * (0.78 + 0.19 * vTaper.y);
  float alpha = min(0.48, 1.85 * vTaper.z * side * lengthwise);
  if (alpha < 0.002) discard;
  vec3 hue = mix(vec3(0.47, 0.55, 0.65), vec3(0.86, 0.9, 0.92), vTaper.w);
  gl_FragColor = vec4(hue, alpha);
}

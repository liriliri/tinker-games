varying vec4 vTaper;

void main() {
  float side = 1.0 - smoothstep(0.0, 1.0, abs(vTaper.x));
  float lengthwise =
    (1.0 - smoothstep(0.24, 1.0, abs(vTaper.y))) * (0.75 + 0.20 * vTaper.y);
  float alpha = min(0.32, 1.55 * vTaper.z * side * lengthwise);
  if (alpha < 0.002) discard;
  vec3 hue = mix(vec3(0.47, 0.55, 0.65), vec3(0.86, 0.9, 0.92), vTaper.w);
  gl_FragColor = vec4(hue, alpha);
}

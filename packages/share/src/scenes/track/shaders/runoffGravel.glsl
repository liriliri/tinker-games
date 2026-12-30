const float gravelFineScale = 4.0;
const float gravelNormalStrength = 0.24;
const float gravelRoughness = 0.985;
const float gravelOcclusion = 0.81;

vec3 runoffGravelColor(sampler2D gravelMap, vec2 uv, float relief) {
  float sand = texture2D(gravelMap, uv * gravelFineScale).a;
  float grains = 1.0 + (sand - 0.6) * 0.32 + (relief - 0.58) * 0.28;
  return vec3(0.115, 0.111, 0.102) * grains;
}

vec2 runoffGravelField(sampler2D gravelMap, vec2 metres) {
  vec2 field =
    mat2(
       0.8,  0.6,
      -0.6,  0.8
    ) *
    metres;
  float bed = texture2D(gravelMap, field * 0.013).a;
  float pockets = texture2D(gravelMap, metres * 0.083 + bed * 0.014).a;
  return vec2(bed, pockets);
}

vec3 runoffGravelTint(vec2 field) {
  float dust = smoothstep(0.44, 0.82, dot(field, vec2(0.55, 0.45)));
  vec3 tint = mix(vec3(0.89, 0.91, 0.94), vec3(1.09, 1.07, 1.04), dust);
  return tint * (1.0 + (field.y - 0.6) * 0.2);
}

float runoffGravelCompaction(sampler2D gravelMap, vec2 tracks, float bed) {
  float rut = texture2D(gravelMap, tracks * vec2(0.19, 0.009)).a;
  return smoothstep(0.55, 0.86, rut) * smoothstep(0.3, 0.72, bed);
}

/**
 * The asphalt shader patches, lifted out of the material factory so the
 * circuit file stays about geometry rather than about a thousand lines of GLSL.
 */
export const ASPHALT_VERT_HEAD = `
attribute vec4 aWear;
varying vec4 vWear;
varying vec3 vWorld;
void main() {
`
export const ASPHALT_VERT_BEGIN = `
#include <begin_vertex>
vWear = aWear;
vWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
`
export const ASPHALT_FRAG_MAIN = `
uniform sampler2D uDetail;
uniform sampler2D uNoiseLattice;
uniform float uNoiseLatticeTexel;
uniform float uDetailScale;
uniform vec3 uTint;
uniform vec3 uMeanAlbedo;
uniform vec2 uRepave;
uniform float uWetness;
uniform float uRainTime;
uniform float uReflStrength;
uniform vec2 uReflFade;
uniform mat4 uReflMatrix;
uniform sampler2D uReflection;
varying vec4 vWear;
varying vec3 vWorld;
vec3 apexNrmTexel = vec3( 0.5, 0.5, 1.0 );
float apexRough = 1.0;
float apexAO = 1.0;
float apexPuddle = 0.0;
float apexSplash = 0.0;

float apexHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
vec2 apexHash2( vec2 p ) {
  return fract( sin( vec2( dot( p, vec2( 127.1, 311.7 ) ),
                           dot( p, vec2( 269.5, 183.3 ) ) ) ) * 43758.5453 );
}
float apexNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  // The lattice is linear-filtered, so one lookup interpolates all four corners.
  return textureLod( uNoiseLattice, ( i + f + 0.5 ) * uNoiseLatticeTexel, 0.0 ).r;
}
float apexFbm( vec2 p ) {
  return apexNoise( p ) * 0.55 + apexNoise( p * 2.17 + 4.7 ) * 0.28
       + apexNoise( p * 4.73 + 11.3 ) * 0.17;
}

// One strike per world-space cell. Keep the expanding front inside the cell
// so each pixel only needs to evaluate one drop, even outside puddles.
vec2 apexRainRipples( vec2 p, float t, float strength ) {
  vec2 cell = floor( p );
  vec2 seed = apexHash2( cell );
  float cycle = t * ( 0.95 + seed.x * 0.85 ) + seed.y;
  float age = fract( cycle ) * 2.0;
  if ( age >= 1.0 ) return vec2( 0.0 );

  vec2 center = 0.24 + 0.52 * apexHash2( cell + floor( cycle ) * 19.7 + 7.1 );
  vec2 d = fract( p ) - center;
  float r = length( d );
  float w = ( r - 0.18 * age ) * 34.0;
  float fade = 1.0 - age;
  float crest = exp( -w * w ) * fade * fade;
  float impact = ( 1.0 - smoothstep( 0.0, 0.075, r ) )
               * ( 1.0 - smoothstep( 0.0, 0.23, age ) );
  apexSplash = strength * ( 0.42 * impact + 0.16 * crest );
  return d / max( r, 0.001 ) * ( -w * crest * strength );
}

// Hex stochastic tiling: three triangular-lattice taps of one tile, each
// randomly offset and axis-flipped, blended by sharpened barycentric weights to
// break the 4 m repeat without a rotated copy.
// Flips are +-1 per axis, never free rotations: sign flips preserve derivative
// magnitude, so all taps share one anisotropic footprint and cell boundaries
// show no mip discontinuity.
void apexHex( vec2 st, out vec2 c1, out vec2 c2, out vec2 c3, out vec3 w ) {
  vec2 sk = st * mat2( 1.0, 0.0, -0.57735027, 1.15470054 );
  vec2 base = floor( sk );
  vec3 t3 = vec3( fract( sk ), 0.0 );
  t3.z = 1.0 - t3.x - t3.y;
  if ( t3.z > 0.0 ) {
    w  = vec3( t3.z, t3.y, t3.x );
    c1 = base; c2 = base + vec2( 0.0, 1.0 ); c3 = base + vec2( 1.0, 0.0 );
  } else {
    w  = vec3( -t3.z, 1.0 - t3.y, 1.0 - t3.x );
    c1 = base + vec2( 1.0 ); c2 = base + vec2( 1.0, 0.0 ); c3 = base + vec2( 0.0, 1.0 );
  }
}
void main() {
`
export const ASPHALT_FRAG_MAP = `
// Road-frame metres: ribbon UVs are (lateral/4, s/4), maps repeat = 1, so this is exact.
float latM = vMapUv.x * 4.0;
float sM   = vMapUv.y * 4.0;
float footLat = max( fwidth( latM ), 1e-5 );
float footS   = max( fwidth( sM ),   1e-5 );

// Aggregate, hex-tiled: one cell is ~1.8 tiles = 7 m, so crossfades are
// macro-scale and the aggregate never blurs against itself.
// Explicit gradients are required: adjacent pixels can land in different cells,
// where the implicit derivative spans a whole tile and blurs texel-thin lines
// to the coarsest mip.
// The narrow-band aggregate must not be sampled at its own frequency: the
// jittered grid peaks at the 13 mm cell pitch, beating a ~16 mm footprint at
// 70 m into a stationary diamond lattice no anisotropy can fix.
// Bias LOD up toward the chip pitch so the aggregate stays below Nyquist and
// hands over to world-space macro layers; under ~8 mm/pixel the bias is 1.
vec2 apexDwx = dFdx( vWorld.xz ), apexDwy = dFdy( vWorld.xz );
float apexFmin = min( length( apexDwx ), length( apexDwy ) );
float apexFmax = max( length( apexDwx ), length( apexDwy ) );
float apexEff = max( apexFmin, apexFmax * 0.125 );
float apexLod = 1.0 + smoothstep( 0.0065, 0.026, apexEff ) * 1.75;

vec2 apexDx = dFdx( vMapUv ) * apexLod, apexDy = dFdy( vMapUv ) * apexLod;
vec2 hc1, hc2, hc3; vec3 hw;
apexHex( vMapUv * 0.55, hc1, hc2, hc3, hw );
hw = hw * hw * hw;  hw *= hw;                       // sharpen (^6)
hw /= ( hw.x + hw.y + hw.z );

vec2 ho1 = apexHash2( hc1 ), ho2 = apexHash2( hc2 + 7.3 ), ho3 = apexHash2( hc3 + 19.1 );
vec2 hf1 = step( vec2( 0.5 ), apexHash2( hc1 + 41.7 ) ) * 2.0 - 1.0;
vec2 hf2 = step( vec2( 0.5 ), apexHash2( hc2 + 63.9 ) ) * 2.0 - 1.0;
vec2 hf3 = step( vec2( 0.5 ), apexHash2( hc3 + 88.1 ) ) * 2.0 - 1.0;
vec2 hu1 = vMapUv * hf1 + ho1 * 37.0;
vec2 hu2 = vMapUv * hf2 + ho2 * 37.0;
vec2 hu3 = vMapUv * hf3 + ho3 * 37.0;

vec3 ta = textureGrad( map, hu1, apexDx * hf1, apexDy * hf1 ).rgb;
vec3 tb = textureGrad( map, hu2, apexDx * hf2, apexDy * hf2 ).rgb;
vec3 tc = textureGrad( map, hu3, apexDx * hf3, apexDy * hf3 ).rgb;
// Variance-preserving blend: a plain weighted sum loses contrast (1/sqrt(3)
// where taps meet), giving a flat wash.
float hgain = inversesqrt( dot( hw, hw ) );
vec4 sampledDiffuseColor = vec4(
  max( ( ta * hw.x + tb * hw.y + tc * hw.z - uMeanAlbedo ) * hgain + uMeanAlbedo, 0.0 ), 1.0 );

vec3 na = textureGrad( normalMap, hu1, apexDx * hf1, apexDy * hf1 ).xyz;
vec3 nb = textureGrad( normalMap, hu2, apexDx * hf2, apexDy * hf2 ).xyz;
vec3 nc = textureGrad( normalMap, hu3, apexDx * hf3, apexDy * hf3 ).xyz;
na.xy = ( na.xy - 0.5 ) * hf1;  nb.xy = ( nb.xy - 0.5 ) * hf2;  nc.xy = ( nc.xy - 0.5 ) * hf3;
apexNrmTexel = vec3(
  ( na.xy * hw.x + nb.xy * hw.y + nc.xy * hw.z ) * hgain + 0.5,
  na.z * hw.x + nb.z * hw.y + nc.z * hw.z );
// ORM is low contrast: one tap from the dominant cell suffices and stays
// registered with the albedo winner.
vec2 ormRG = textureGrad( roughnessMap, hu1, apexDx * hf1, apexDy * hf1 ).rg;
apexAO = ormRG.r;
apexRough = ormRG.g;

vec4 det = texture2D( uDetail, vWorld.xz * uDetailScale );
vec4 det2 = texture2D( uDetail, vWorld.xz * uDetailScale * 0.379 + vec2( 0.37, 0.81 ) );

// Macro tone, world space: the tile has no low-frequency content (see
// procedural.js), so metre-and-up variation comes from non-repeating
// world-space octaves (120 m to 1.4 m) plus the mask's blue channel at two
// scales. Real race surfaces vary about +-25 % in tone.
float macro = apexNoise( vWorld.xz * 0.0083 ) * 0.40
            + apexNoise( vWorld.xz * 0.0261 + 13.1 ) * 0.29
            + apexNoise( vWorld.xz * 0.0930 + 47.9 ) * 0.19
            + apexNoise( vWorld.xz * 0.7100 + 91.3 ) * 0.12;
sampledDiffuseColor.rgb *= 0.585 + macro * 0.44;
sampledDiffuseColor.rgb *= 0.88 + det.b * 0.17 + det2.b * 0.10;

// Missing octaves, 0.20 m and 0.70 m: between the 13 mm chipping and the
// 12-120 m macro wash, finished asphalt has binder- and stone-rich pockets a
// hand's width apart and roller passes along the laying direction about a metre
// apart; both are world-space analytic and cannot tile.
// Both fade with pixel footprint: a 0.20 m feature is five pixels at 25 m and
// half a pixel at 250 m, and unfaded half-pixel noise crawls.
float efA = 1.0 - smoothstep( 0.050, 0.150, apexEff );
float efB = 1.0 - smoothstep( 0.018, 0.060, apexEff );
float mid = ( apexNoise( vWorld.xz * 1.42 ) - 0.5 ) * efA
          + ( apexNoise( vWorld.xz * 4.85 + 21.7 ) - 0.5 ) * 0.55 * efB;
// Roller passes are strongly anisotropic: 1.6 m across and tens of metres long, the width of a screed pass.
float roller = ( apexNoise( vec2( latM * 0.62, sM * 0.035 ) ) - 0.5 ) * efA;
sampledDiffuseColor.rgb *= 1.0 + mid * 0.36 + roller * 0.13;
apexRough = clamp( apexRough - mid * 0.15 - roller * 0.06, 0.30, 1.0 );

// Loose grit and rubber crumb, ~8 cm: with the 13 mm chipping LOD-biased away,
// an 8 cm field of shed rubber and stone dust restores high-frequency detail;
// at four to five pixels at broadcast range and half a metre at walking
// distance it stays resolved and never aliases.
float crumbFade = 1.0 - smoothstep( 0.013, 0.040, apexEff );
float crumb = ( apexNoise( vWorld.xz * 12.6 + 5.3 ) - 0.5 ) * crumbFade;
sampledDiffuseColor.rgb *= 1.0 + crumb * 0.26;
apexRough = clamp( apexRough + crumb * 0.12, 0.30, 1.0 );
// Age drifts hue with value: fresh binder is blue-black, oxidised asphalt
// neutral grey. Never author tarmac brown; warm light and the grade lift red
// into wet sand.
float age = clamp( macro * 0.75 + det2.b * 0.5, 0.0, 1.0 );
sampledDiffuseColor.rgb *= mix( vec3( 0.93, 0.98, 1.11 ), vec3( 1.02, 1.00, 0.98 ), age );

// A fresh patch is darker than the oxidised surface and an old one lighter;
// vary the sign or every repair reads as the same grey rectangle.
float patchAmt = max( det.g, det2.g * 0.6 );
float patchAge = step( 0.5, apexNoise( vWorld.xz * 0.019 + 27.0 ) );
sampledDiffuseColor.rgb *= mix( 1.0, mix( 0.82, 1.22, patchAge ), patchAmt );
apexRough = mix( apexRough, 1.0, patchAmt * 0.34 );
// A repair reads by its bitumen-filled joint, a dark outline that outlasts its
// tone; the soft mask's 0.5 iso-contour gives that outline for free.
// Use det.g alone, never the max with the 126 m rescale, whose slow curving
// contour reads as a damp patch.
float patchEdge = smoothstep( 0.26, 0.46, det.g ) * smoothstep( 0.74, 0.54, det.g );
sampledDiffuseColor.rgb *= mix( 1.0, 0.60, patchEdge );
apexRough = mix( apexRough, 0.74, patchEdge * 0.8 );

// Paving joints: asphalt is laid in 3.75 m screed passes, leaving longitudinal
// cold joints along travel and transverse joints where the paving train
// stopped; both are analytic in road-frame metres with a coverage term (line
// width over pixel footprint) so they fade with distance instead of aliasing
// to dashes.
// Joints are not ruled lines: a screed wanders a hand's width over a hundred
// metres, pass width varies and most length is invisible, so exact-pitch
// straight lines would read as tile seams.
float laneF = ( latM + 1.35 ) / 3.75;
float laneI = floor( laneF + 0.5 );
float wander = ( apexHash( vec2( laneI, 5.0 ) ) - 0.5 ) * 1.10
             + ( apexNoise( vec2( sM * 0.017, laneI * 3.3 ) ) - 0.5 ) * 0.75;
float dLong = abs( latM + 1.35 - laneI * 3.75 - wander );
// 26 mm sealed joint (saw cut plus overband), not 11 mm, which becomes sub-pixel
// past twenty metres and erases longitudinal structure at broadcast range.
float covLong = clamp( ( 0.026 - dLong ) / footLat + 0.5, 0.0, 1.0 )
              * smoothstep( 0.30, 0.66, apexNoise( vec2( sM * 0.0125, laneI * 7.1 ) ) );

float segT = floor( sM / 57.0 );
float jitT = ( apexHash( vec2( segT, 17.0 ) ) - 0.5 ) * 22.0;
float dTrans = abs( sM - ( segT * 57.0 + 28.5 + jitT ) );
float covTrans = clamp( ( 0.016 - dTrans ) / footS + 0.5, 0.0, 1.0 );

// Resurfaced section: one relaid stretch is darker and finer, with hard
// transverse joints at both ends; uRepave is (sStart, sEnd) in metres.
float inRep = step( uRepave.x, sM ) * step( sM, uRepave.y );
float dRep = min( abs( sM - uRepave.x ), abs( sM - uRepave.y ) );
float covRep = clamp( ( 0.026 - dRep ) / footS + 0.5, 0.0, 1.0 );
sampledDiffuseColor.rgb *= mix( 1.0, 0.90, inRep );
apexRough = mix( apexRough, apexRough - 0.05, inRep );

float joint = max( max( covLong * 0.62, covTrans * 0.92 ), covRep );
sampledDiffuseColor.rgb *= mix( 1.0, 0.68, joint );
apexRough = mix( apexRough, 0.80, joint * 0.7 );

// Edge line, analytic LOD: the 0.14 m painted line is real geometry (see
// _buildLines), but at 200 m it is a third of a pixel and rasterises into a
// dashed lane divider.
// Draw a coverage-term grey underneath: the mesh's negative polygon offset wins
// where resolved, so the line hands over instead of breaking up.
float dEdge = abs( vWear.w + 0.16 );
float covEdge = clamp( ( 0.07 - dEdge ) / footLat + 0.5, 0.0, 1.0 );
sampledDiffuseColor.rgb = mix( sampledDiffuseColor.rgb, vec3( 0.52, 0.515, 0.495 ), covEdge );
apexRough = mix( apexRough, 0.78, covEdge );

// Tar snakes are near-black sealant, glossier than aggregate but not
// mirror-like: at grazing angles a 0.42 roughness lobe reflects the whole sky
// and blows each snake into a white ribbon, whereas sealant is smooth asphalt,
// not glass.
// A 150 mm band is a fifth of a pixel from an establishing camera, so the mip
// chain averages it away; once the footprint exceeds the band, det.r is the
// coverage fraction, so scaling it up restores average darkening and the
// cracks soften with distance instead of vanishing.
float tarGain = 1.25 + smoothstep( 0.05, 0.55, apexEff ) * 2.6;
float tar = clamp( max( det.r, det2.r * 0.55 ) * tarGain, 0.0, 1.0 );
sampledDiffuseColor.rgb = mix( sampledDiffuseColor.rgb, vec3( 0.034, 0.032, 0.033 ), tar * 0.78 );
apexRough = mix( apexRough, 0.72, tar * 0.8 );
apexNrmTexel.xy = mix( apexNrmTexel.xy, vec2( 0.5 ), tar * 0.7 );

// Racing line: the true minimum-curvature line, not the centreline. vWear.z
// carries its signed lateral offset in units of 8 m, interpolated along the
// ribbon, so the band swings to the kerb at apexes.
// Evaluate per pixel, not in vertex colour: the ribbon's 0.42 m column pitch
// cannot resolve a transition, so the attribute is only a low-frequency gate
// and the band's shape and contrast are built here.
float dLine = latM - vWear.z * 8.0;
// Traffic scallops the edge of a rubbered band over tens of metres; it is never ruled.
float wob = ( apexNoise( vec2( sM * 0.028, 11.0 ) ) - 0.5 ) * 1.7
          + ( apexNoise( vec2( sM * 0.130, 27.0 ) ) - 0.5 ) * 0.55;
float aLine = abs( dLine - wob );
// Three lobes: the polished core reads at slow camera speed, while the
// low-frequency 11 m halo is what survives a 1/60 s motion smear in the chase shot.
float lCore = smoothstep( 1.30, 0.12, aLine );
float lBand = smoothstep( 3.20, 1.00, aLine );
float lHalo = smoothstep( 5.60, 2.60, aLine );
// Braking zones are several times blacker than flat-out kinks; the start-line launch box is blacker still.
float traffic = clamp( 0.50 + vWear.y * 1.60 + vWear.x * 0.55, 0.0, 1.45 );
float lay = clamp( ( lCore * 0.60 + lBand * 0.28 + lHalo * 0.14 ) * traffic, 0.0, 1.0 );
// Tyre-deposited rubber: mottle it and stop it at the track limit.
lay *= 0.66 + 0.62 * apexFbm( vWorld.xz * 0.085 );
lay *= smoothstep( 0.55, -0.25, vWear.w );
// Laid rubber is black-grey: a blue cast like fresh bitumen's would tint a third
// of the road and desaturate the whole grid frame, so leave it neutral.
sampledDiffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.618, 0.621, 0.634 ), lay );
// Only the core is polished (the 2.6 m a car tracks over); the halo is a stain
// over bare aggregate, so flattening normal and roughness across the whole 11 m
// band would erase detail over a third of the road.
float polish = lCore * traffic * 0.62;
apexRough = mix( apexRough, 0.56, polish );
apexNrmTexel.xy = mix( apexNrmTexel.xy, vec2( 0.5 ), polish * 0.55 );

// Marbles and the dirty shoulder: shed rubber and dust sweep outboard to the
// white line; vWear.w is signed metres outboard of the track limit and linear
// in lateral, so evaluate bands here rather than at 0.42 m vertex pitch.
float outM = vWear.w;
float marb = smoothstep( -3.6, -1.2, outM ) * smoothstep( 0.12, -0.42, outM )
           * ( 1.0 - lay * 0.80 );
marb *= 0.45 + 0.55 * apexFbm( vWorld.xz * 0.26 );
// Marbles are 4-8 cm black rubber pellets on a lighter dust band, so they need
// their own frequency; fade them below ~3 px to avoid aliasing.
float pellet = smoothstep( 0.60, 0.90, apexNoise( vWorld.xz * 16.0 ) )
             * marb * ( 1.0 - smoothstep( 0.012, 0.040, apexEff ) );
sampledDiffuseColor.rgb *= vec3( 1.0 ) + marb * vec3( 0.22, 0.18, 0.08 );
sampledDiffuseColor.rgb *= 1.0 - pellet * 0.40;
apexRough = mix( apexRough, 1.0, marb * 0.85 );
// Outside the line: dirty, desaturated asphalt.
float sho = smoothstep( -0.05, 0.95, outM );
sampledDiffuseColor.rgb *= mix( 1.0, 0.90, sho );

// Lock-up streaks: three candidates per 9 m braking zone, scattered about the
// racing line and ~55 % present; footprint-grown width keeps a 12 cm streak
// from aliasing into dashes at range.
float skid = 0.0;
float brake = vWear.y;
if ( brake > 0.02 ) {
  float lineLat = vWear.z * 8.0;
  for ( int k = 0; k < 3; k ++ ) {
    float fk = float( k );
    float sc = sM / 9.0 - fk * 0.37;
    float cell = floor( sc );
    vec2 hid = vec2( cell, fk * 31.0 + 5.0 );
    if ( apexHash( hid ) > 0.45 ) {
      float h2 = apexHash( hid + 19.0 );
      float h3 = apexHash( hid + 47.0 );
      float lat0 = lineLat + ( h2 - 0.5 ) * 5.6;
      float wob = ( apexNoise( vec2( sM * 0.5, cell ) ) - 0.5 ) * 0.12;
      float wdt = mix( 0.075, 0.150, h3 );
      float d = abs( latM - lat0 - wob );
      float f = fract( sc );
      float along = smoothstep( 0.0, 0.07, f ) * smoothstep( 0.66, 0.34, f );
      skid = max( skid, smoothstep( wdt + footLat, wdt * 0.3, d )
                      * along * ( 0.5 + 0.5 * h3 ) );
    }
  }
  skid *= smoothstep( 0.02, 0.30, brake );
}
sampledDiffuseColor.rgb *= mix( 1.0, 0.44, skid );
apexRough = mix( apexRough, 0.68, skid * 0.85 );
apexNrmTexel.xy = mix( apexNrmTexel.xy, vec2( 0.5 ), skid * 0.5 );

// Specular anti-aliasing: at 10-15 deg viewing, a pixel footprint stretches
// ~1/sin(depression) across the road, so widen the roughness lobe with
// footprint to keep resolved sheen and fold the rest into the aggregate.
vec2 apexFoot = fwidth( vWorld.xz );
float footprintRoughness = clamp( length( apexFoot ) * 1.6, 0.0, 0.32 );
apexRough = clamp( apexRough + footprintRoughness, 0.0, 1.0 );

// Wet asphalt & subtle drainage film (anisotropic along track direction, no polka-dot blobs).
if ( uWetness > 0.001 ) {
  // Real F1 tarmac pools along longitudinal ruts and outer edges, not circular blobs.
  float edgeDrain = smoothstep( 1.8, 6.2, abs( latM ) );
  float streak = apexFbm( vec2( latM * 0.52, sM * 0.028 ) ) * 0.65
               + apexNoise( vec2( latM * 1.15, sM * 0.095 ) + 13.7 ) * 0.35;
  float film = clamp( streak * 0.72 + edgeDrain * 0.38 + ( det.b - 0.5 ) * 0.16 - lCore * 0.24, 0.0, 1.0 );
  float dampness = uWetness * mix( 0.42, 1.0, smoothstep( 0.19, 0.69, film ) );
  apexPuddle = uWetness * smoothstep( 0.57, 0.82, film );

  // A shallow film darkens aggregate; pooled water mutes its normal relief.
  sampledDiffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.65, 0.69, 0.73 ), dampness );
  float dampRough = clamp( 0.41 + ( apexRough - 0.45 ) * 0.50, 0.32, 0.68 );
  float puddleRough = 0.18 + footprintRoughness * 0.72;
  apexRough = mix( mix( apexRough, dampRough, dampness ), puddleRough, apexPuddle );
  apexNrmTexel.xy = mix( apexNrmTexel.xy, vec2( 0.5 ), dampness * 0.12 + apexPuddle * 0.48 );

  float camDist = length( vWorld - cameraPosition );
  float detailFade = 1.0 - smoothstep( 14.0, 46.0, camDist );
  float rippleAmt = ( 1.0 - smoothstep( 6.0, 24.0, camDist ) )
                  * mix( dampness * 0.35, 1.0, apexPuddle );
  if ( rippleAmt > 0.01 ) {
    vec2 rip = apexRainRipples( vWorld.xz * 1.65, uRainTime, rippleAmt ) * 0.06;
    apexNrmTexel.xy = clamp( apexNrmTexel.xy + rip, 0.0, 1.0 );
  }
  // Distant unresolved rain dimples gently broaden the specular lobe.
  apexRough = clamp( apexRough + ( 1.0 - detailFade ) * 0.07 * dampness, 0.11, 1.0 );
}

sampledDiffuseColor.rgb *= uTint;
diffuseColor *= sampledDiffuseColor;
`
export const ASPHALT_FRAG_ROUGH = `
float roughnessFactor = roughness * apexRough;
`
export const ASPHALT_FRAG_NORMAL = `
vec3 mapN = apexNrmTexel * 2.0 - 1.0;
mapN.xy *= normalScale;
normal = normalize( tbn * mapN );
`
export const ASPHALT_FRAG_AO = `
float ambientOcclusion = mix( ( apexAO - 1.0 ) * aoMapIntensity + 1.0, 1.0, apexPuddle * 0.35 );
reflectedLight.indirectDiffuse *= ambientOcclusion;

// Use the geometric grade so asphalt grain cannot flicker the glare limit.
vec3 roadNormal = normalize( transpose( mat3( viewMatrix ) ) * nonPerturbedNormal );
float slopeFade = smoothstep( 0.018, 0.075, length( roadNormal.xz ) );
#if defined( USE_ENVMAP ) && defined( STANDARD )
  float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );
  reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNV, ambientOcclusion, material.roughness );
#endif
// Roll off combined sky and direct glare relative to the lit road surface.
vec3 roadDiffuse = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
vec3 roadSpecular = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
float specLimit = 0.5 * max( dot( roadDiffuse, vec3( 0.2126, 0.7152, 0.0722 ) ), 0.001 );
float specPeak = max( roadSpecular.r, max( roadSpecular.g, roadSpecular.b ) );
float specScale = mix( 1.0, specLimit / ( specLimit + specPeak ), slopeFade );
reflectedLight.directSpecular *= specScale;
reflectedLight.indirectSpecular *= specScale;
`

// Planar reflection of cars, barriers, grandstands and sky smeared vertically
// along the wet asphalt (inspired by f1-rain-race asphalt.js).
export const ASPHALT_FRAG_REFLECTION = `
if ( uWetness > 0.001 && uReflStrength > 0.001 ) {
  vec4 reflClip = uReflMatrix * vec4( vWorld, 1.0 );
  // The reflection camera mirrors a horizontal plane. Fade its contribution
  // where the road tilts away from that plane.
  float planeAlignment = 1.0 - slopeFade;
  if ( reflClip.w > 0.05 && planeAlignment > 0.002 ) {
    vec2 reflUV = reflClip.xy / reflClip.w * 0.5 + 0.5;
    vec2 nrmSlope = ( apexNrmTexel.xy - 0.5 );
    float distToCam = length( vWorld - cameraPosition );
    float calmWater = smoothstep( 0.08, 0.65, apexPuddle );
    // Standing water follows the reflection plane. Asphalt microdetail only
    // distorts the thinner film, where a coherent silhouette is less likely.
    reflUV += nrmSlope * vec2( 0.007, 0.015 ) * mix( 1.0, 0.16, calmWater );

    float border = min( min( reflUV.x, 1.0 - reflUV.x ), min( reflUV.y, 1.0 - reflUV.y ) );
    float edgeMask = smoothstep( 0.0, 0.045, border );
    vec2 reflectionSize = vec2( textureSize( uReflection, 0 ) );
    float distFade = 1.0 - smoothstep( uReflFade.x, uReflFade.y, distToCam );
    if ( edgeMask > 0.002 && distFade > 0.002 ) {
      // Use the original reflection where water is smooth, and soften only
      // the thin film and the far field. Offsets are in reflection texels.
      float sharp = calmWater * smoothstep( 0.15, 0.85, distFade );
      float mip = mix( 1.45, 0.0, sharp );
      vec3 reflCol = textureLod( uReflection, reflUV, mip ).rgb;
      if ( sharp < 0.96 ) {
        vec2 off = vec2( 0.15, 1.15 ) / reflectionSize;
        vec3 soft = textureLod( uReflection, reflUV - off, mip ).rgb
                  + textureLod( uReflection, reflUV + off, mip ).rgb;
        reflCol = mix( reflCol, soft * 0.5, 0.45 * ( 1.0 - sharp ) );
      }
      // Guard against NaN/Inf from the HalfFloat mip chain (which bloom expands into black blotches).
      if ( !( reflCol.r >= 0.0 && reflCol.g >= 0.0 && reflCol.b >= 0.0 ) ) {
        reflCol = vec3( 0.0 );
      }
      reflCol = clamp( reflCol, vec3( 0.0 ), vec3( 12.0 ) );
      // Soft-roll HDR spikes so bright sky breaks or painted lines don't blow out on wet tarmac.
      reflCol = reflCol / ( vec3( 1.0 ) + reflCol * 0.85 ) * 0.78;

      vec3 viewDir = normalize( cameraPosition - vWorld );
      float ndv = clamp( dot( roadNormal, viewDir ), 0.0, 1.0 );
      float skim = clamp( 1.0 - ndv + nrmSlope.y * 0.14, 0.0, 1.0 );
      float skim2 = skim * skim;
      float fresnel = 0.0204 + 0.9796 * skim2 * skim2 * skim;
      // Give near puddles clearer contrast without boosting the whole wet road.
      float nearPuddle = calmWater * ( 1.0 - smoothstep( 12.0, 34.0, distToCam ) );
      float filmCoat = ( mix( 0.45, 0.95, apexPuddle ) + 0.17 * nearPuddle ) * uWetness;
      float reflMask = clamp( fresnel * filmCoat * edgeMask * distFade * uReflStrength * planeAlignment, 0.0, mix( 0.56, 0.66, nearPuddle ) );
      outgoingLight = mix( outgoingLight, reflCol, reflMask );
    }
  }
}
outgoingLight += vec3( 0.78, 0.9, 1.0 ) * apexSplash;
#include <opaque_fragment>
`

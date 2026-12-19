/**
 * The asphalt shader patches, lifted out of the material factory so the
 * circuit file stays about geometry rather than about a thousand lines of GLSL.
 */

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
uniform float uDetailScale;
uniform vec3 uTint;
uniform vec3 uMeanAlbedo;
uniform vec2 uRepave;
varying vec4 vWear;
varying vec3 vWorld;
vec3 apexNrmTexel = vec3( 0.5, 0.5, 1.0 );
float apexRough = 1.0;
float apexAO = 1.0;

float apexHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
vec2 apexHash2( vec2 p ) {
  return fract( sin( vec2( dot( p, vec2( 127.1, 311.7 ) ),
                           dot( p, vec2( 269.5, 183.3 ) ) ) ) * 43758.5453 );
}
float apexNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  float a = apexHash( i ), b = apexHash( i + vec2( 1.0, 0.0 ) );
  float c = apexHash( i + vec2( 0.0, 1.0 ) ), d = apexHash( i + vec2( 1.0, 1.0 ) );
  return mix( mix( a, b, f.x ), mix( c, d, f.x ), f.y );
}
float apexFbm( vec2 p ) {
  return apexNoise( p ) * 0.55 + apexNoise( p * 2.17 + 4.7 ) * 0.28
       + apexNoise( p * 4.73 + 11.3 ) * 0.17;
}

// ---- HEX STOCHASTIC TILING ------------------------------------
// Three triangular-lattice taps of the SAME tile, each at its own
// random offset and axis flip, blended by sharpened barycentric
// weights. That is what removes the 4 m repeat outright, instead of
// hiding it under a second rotated copy (which only turns one
// periodicity into a longer one, and cost the aggregate half its
// contrast on the way).
//
// The flips are +-1 per axis, never a free rotation: a sign flip
// leaves the derivative MAGNITUDE untouched, so the anisotropic
// filter footprint is identical for all three taps and there is no
// mip discontinuity at a cell boundary.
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
// Road-frame metres. The ribbon is UV'd as (lateral/4, s/4) and the
// maps are at repeat = 1, so this is exact.
float latM = vMapUv.x * 4.0;
float sM   = vMapUv.y * 4.0;
float footLat = max( fwidth( latM ), 1e-5 );
float footS   = max( fwidth( sM ),   1e-5 );

// ---- AGGREGATE, HEX-TILED --------------------------------------
// One hex cell is ~1.8 tiles = 7 m, so the crossfades are macro
// scale and the aggregate inside each cell is never blurred against
// itself. Explicit gradients: adjacent pixels can land in different
// cells, and the implicit derivative across that boundary is a
// whole tile wide, which would blur one texel-thin line to the
// coarsest mip along every cell edge.
//
// THE AGGREGATE IS A NARROW-BAND SIGNAL AND IT MUST NOT BE SAMPLED
// AT ITS OWN FREQUENCY. A jittered cell grid still has a spectral
// peak at the cell pitch (13 mm here). A broadcast lens at 70 m
// puts one pixel's MINOR footprint at ~16 mm, so the mip the GPU
// picks has texels the same size as a chipping, and the two beat
// into a stationary diamond lattice about a metre across — the
// "periodic crosshatch weave" the whole surface was failing on. No
// amount of anisotropy fixes it; the sampling rate is the problem.
// Bias the LOD up as the effective (anisotropy-clamped) footprint
// approaches the chip pitch, so the aggregate is always filtered to
// below Nyquist and hands over to the world-space macro layers
// instead of aliasing. Under ~8 mm/pixel — which is everything
// inside about 12 m of a chase camera — the bias is exactly 1.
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
// Variance-preserving blend. A plain weighted sum of three taps has
// 1/sqrt(3) of the contrast of one tap wherever they meet, which is
// exactly the "flat featureless wash" a naive crossfade produces.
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
// ORM is low contrast and never carries a recognisable feature, so
// one tap is enough; taking it from the dominant cell keeps it
// registered with the aggregate that actually won the albedo blend.
vec2 ormRG = textureGrad( roughnessMap, hu1, apexDx * hf1, apexDy * hf1 ).rg;
apexAO = ormRG.r;
apexRough = ormRG.g;

vec4 det = texture2D( uDetail, vWorld.xz * uDetailScale );
vec4 det2 = texture2D( uDetail, vWorld.xz * uDetailScale * 0.379 + vec2( 0.37, 0.81 ) );

// ---- MACRO TONE, WORLD SPACE -----------------------------------
// The tile carries NO low-frequency content by construction (see
// procedural.js), so every metre-and-up variation has to be laid on
// here, from sources that do not repeat. Four incommensurate octaves
// from 120 m down to 1.4 m plus the 48 m mask's own blue channel at
// two scales. Round 3 ran this at +-12 % and the result was a flat
// wash; a photograph of a race surface runs about +-25 %.
float macro = apexNoise( vWorld.xz * 0.0083 ) * 0.40
            + apexNoise( vWorld.xz * 0.0261 + 13.1 ) * 0.29
            + apexNoise( vWorld.xz * 0.0930 + 47.9 ) * 0.19
            + apexNoise( vWorld.xz * 0.7100 + 91.3 ) * 0.12;
sampledDiffuseColor.rgb *= 0.585 + macro * 0.44;
sampledDiffuseColor.rgb *= 0.88 + det.b * 0.17 + det2.b * 0.10;

// ---- THE MISSING OCTAVES: 0.20 m and 0.70 m --------------------
// Between the 13 mm chipping baked into the tile and the 12-120 m
// macro wash there was NOTHING, which is the whole of "one noise
// frequency": a surface with a grain and a tone and no body. A
// finished surface course carries binder-rich and stone-rich
// pockets at roughly a hand's width, and roller passes that run
// ALONG the laying direction at roughly a metre. Both are analytic
// in world space, so neither can tile.
//
// Both fade out on the pixel footprint. These are the two scales
// that pass through Nyquist inside the frame — a 0.20 m feature is
// five pixels at 25 m and half a pixel at 250 m — and an unfaded
// half-pixel noise is exactly the crawling shimmer the review
// predicted the single aggregate frequency would produce.
float efA = 1.0 - smoothstep( 0.050, 0.150, apexEff );
float efB = 1.0 - smoothstep( 0.018, 0.060, apexEff );
float mid = ( apexNoise( vWorld.xz * 1.42 ) - 0.5 ) * efA
          + ( apexNoise( vWorld.xz * 4.85 + 21.7 ) - 0.5 ) * 0.55 * efB;
// Roller passes: strongly anisotropic, 1.6 m across and tens of
// metres long, because that is the width of a screed pass.
float roller = ( apexNoise( vec2( latM * 0.62, sM * 0.035 ) ) - 0.5 ) * efA;
sampledDiffuseColor.rgb *= 1.0 + mid * 0.36 + roller * 0.13;
apexRough = clamp( apexRough - mid * 0.15 - roller * 0.06, 0.30, 1.0 );

// ---- LOOSE GRIT AND RUBBER CRUMB, ~8 cm ------------------------
// The 13 mm chipping in the tile HAS to be LOD-biased away as the
// footprint approaches the chip pitch or it beats against the pixel
// grid into a diamond lattice (see above), which leaves a broadcast
// frame with no high-frequency content on the road at all — and a
// gradient-energy measurement says so. An 8 cm crumb field is four
// to five pixels at broadcast range and half a metre of texture at
// walking distance, so it is always resolved and never aliased; a
// real racing surface is covered in exactly this, shed rubber and
// stone dust swept into every low spot.
float crumbFade = 1.0 - smoothstep( 0.013, 0.040, apexEff );
float crumb = ( apexNoise( vWorld.xz * 12.6 + 5.3 ) - 0.5 ) * crumbFade;
sampledDiffuseColor.rgb *= 1.0 + crumb * 0.26;
apexRough = clamp( apexRough + crumb * 0.12, 0.30, 1.0 );
// Age drifts the hue as well as the value: fresh binder is blue-black,
// an oxidised, bleached surface is neutral grey. TARMAC IS NEVER
// BROWN — the sun at 15:20 is already warm and the grade lifts red
// again, so anything warm authored here lands as wet sand.
float age = clamp( macro * 0.75 + det2.b * 0.5, 0.0, 1.0 );
sampledDiffuseColor.rgb *= mix( vec3( 0.93, 0.98, 1.11 ), vec3( 1.02, 1.00, 0.98 ), age );

// Local repairs. A fresh patch is DARKER than the oxidised surface
// around it and an old one is lighter, so the sign has to vary or
// every repair on the circuit reads as the same grey rectangle.
float patchAmt = max( det.g, det2.g * 0.6 );
float patchAge = step( 0.5, apexNoise( vWorld.xz * 0.019 + 27.0 ) );
sampledDiffuseColor.rgb *= mix( 1.0, mix( 0.82, 1.22, patchAge ), patchAmt );
apexRough = mix( apexRough, 1.0, patchAmt * 0.34 );
// A REPAIR IS DEFINED BY ITS JOINT, not by its tone. The saw cut is
// filled with bitumen and reads as a dark rectangle OUTLINE from a
// helicopter long after the patch itself has weathered to the same
// grey as the road. The mask is soft-edged by construction, so its
// 0.5 iso-contour is exactly that outline and costs no extra taps.
// Take it off det.g ALONE, never the max with the 126 m rescale:
// that second copy's iso-contour is a slow, curving surface and its
// outline photographs as a damp patch, not as a saw cut.
float patchEdge = smoothstep( 0.26, 0.46, det.g ) * smoothstep( 0.74, 0.54, det.g );
sampledDiffuseColor.rgb *= mix( 1.0, 0.60, patchEdge );
apexRough = mix( apexRough, 0.74, patchEdge * 0.8 );

// ---- PAVING JOINTS ---------------------------------------------
// A racing surface is laid in 3.75 m screed passes, so it carries
// longitudinal cold joints roughly parallel to the direction of
// travel, plus a transverse construction joint wherever the paving
// train stopped. Both are analytic in road-frame metres, and both
// use a coverage term (line width over pixel footprint) so a joint
// fades out with distance instead of aliasing into a dashed line.
//
// A JOINT IS NOT A RULED LINE. Round 3 drew them at an exact 3.75 m
// pitch with no lateral wander and 0.56 of the surrounding value,
// and two of them ran dead straight clean across the frame — read,
// correctly, as texture tile seams. A screed wanders a hand's width
// over a hundred metres, the pass width varies, and most of the
// joint length is invisible.
float laneF = ( latM + 1.35 ) / 3.75;
float laneI = floor( laneF + 0.5 );
float wander = ( apexHash( vec2( laneI, 5.0 ) ) - 0.5 ) * 1.10
             + ( apexNoise( vec2( sM * 0.017, laneI * 3.3 ) ) - 0.5 ) * 0.75;
float dLong = abs( latM + 1.35 - laneI * 3.75 - wander );
// 26 mm of sealed joint, not 11: a cold joint is a saw cut plus an
// overband, and at 11 mm it was a sub-pixel line everywhere past
// twenty metres, so the surface lost its longitudinal structure at
// exactly the range where a broadcast lens spends its time.
float covLong = clamp( ( 0.026 - dLong ) / footLat + 0.5, 0.0, 1.0 )
              * smoothstep( 0.30, 0.66, apexNoise( vec2( sM * 0.0125, laneI * 7.1 ) ) );

float segT = floor( sM / 57.0 );
float jitT = ( apexHash( vec2( segT, 17.0 ) ) - 0.5 ) * 22.0;
float dTrans = abs( sM - ( segT * 57.0 + 28.5 + jitT ) );
float covTrans = clamp( ( 0.016 - dTrans ) / footS + 0.5, 0.0, 1.0 );

// ---- RESURFACED SECTION ----------------------------------------
// One stretch of the lap was relaid: a different asphalt age, darker
// and finer than the oxidised majority, with a hard transverse joint
// at each end. uRepave is (sStart, sEnd) in metres.
float inRep = step( uRepave.x, sM ) * step( sM, uRepave.y );
float dRep = min( abs( sM - uRepave.x ), abs( sM - uRepave.y ) );
float covRep = clamp( ( 0.026 - dRep ) / footS + 0.5, 0.0, 1.0 );
sampledDiffuseColor.rgb *= mix( 1.0, 0.90, inRep );
apexRough = mix( apexRough, apexRough - 0.05, inRep );

float joint = max( max( covLong * 0.62, covTrans * 0.92 ), covRep );
sampledDiffuseColor.rgb *= mix( 1.0, 0.68, joint );
apexRough = mix( apexRough, 0.80, joint * 0.7 );

// ---- EDGE LINE, ANALYTIC LOD -----------------------------------
// The painted edge line is real geometry (0.14 m wide, see
// _buildLines) and at 200 m that quad is a third of a pixel across:
// it rasterises into a DASHED line, which reads as a lane divider
// rather than a track limit. Same coverage term as the paving joints,
// drawn UNDER the geometry — the mesh carries a negative polygon
// offset and wins wherever it is actually resolved — so the line
// hands over to a correctly anti-aliased grey instead of breaking up.
float dEdge = abs( vWear.w + 0.16 );
float covEdge = clamp( ( 0.07 - dEdge ) / footLat + 0.5, 0.0, 1.0 );
sampledDiffuseColor.rgb = mix( sampledDiffuseColor.rgb, vec3( 0.52, 0.515, 0.495 ), covEdge );
apexRough = mix( apexRough, 0.78, covEdge );

// Tar snakes: near-black sealant, glossier than the aggregate — but
// 0.42 is a near-mirror. On a horizontal plane seen at the grazing
// angles a track spends its screen area at, a 0.42 lobe hands the
// sealant the whole sky and each snake blows out to a bright white
// ribbon on dark tarmac. Sealant is smooth ASPHALT, not glass.
// A 150 mm sealant band is a fifth of a pixel from an establishing
// camera, so the mip chain averages it away to nothing and the whole
// crack network vanishes exactly where it is doing the most work —
// a wide shot of a race track is mostly tarmac and it cannot be
// blank. Once the footprint is wider than the band, det.r IS the
// coverage fraction, so scaling it back up recovers the average
// darkening the crack should be contributing to that pixel; the
// line goes soft with distance instead of disappearing.
float tarGain = 1.25 + smoothstep( 0.05, 0.55, apexEff ) * 2.6;
float tar = clamp( max( det.r, det2.r * 0.55 ) * tarGain, 0.0, 1.0 );
sampledDiffuseColor.rgb = mix( sampledDiffuseColor.rgb, vec3( 0.034, 0.032, 0.033 ), tar * 0.78 );
apexRough = mix( apexRough, 0.72, tar * 0.8 );
apexNrmTexel.xy = mix( apexNrmTexel.xy, vec2( 0.5 ), tar * 0.7 );

// ---- THE RACING LINE -------------------------------------------
// THIS IS THE TRUE LINE, NOT THE CENTRELINE. vWear.z carries the
// minimum-curvature line's own signed lateral offset (in units of
// 8 m), interpolated exactly along the ribbon, so the band swings
// out to the kerb at every apex and back across the road between
// corners — the single most legible feature of a real circuit from
// a broadcast tower, and the one this surface has never had.
//
// Evaluating it PER PIXEL rather than in vertex colour is what gives
// it an edge: the ribbon's 0.42 m column pitch cannot resolve a
// transition, so a vertex-baked band is a wash by construction. The
// vertex attribute stays as a low-frequency gate (it knows where the
// paved surface is, and where the grid's launch rubber goes); the
// shape and the contrast are built here.
float dLine = latM - vWear.z * 8.0;
// The edge of a rubbered band is never a ruled line: twenty cars
// scallop it over tens of metres.
float wob = ( apexNoise( vec2( sM * 0.028, 11.0 ) ) - 0.5 ) * 1.7
          + ( apexNoise( vec2( sM * 0.130, 27.0 ) ) - 0.5 ) * 0.55;
float aLine = abs( dLine - wob );
// Three lobes at three widths. The polished core is what a slow
// camera sees; the halo is a low-frequency 11 m-wide gradient that
// is the only part of this guaranteed to survive a 1/60 s motion
// smear, which is what keeps the line readable in the chase shot.
float lCore = smoothstep( 1.30, 0.12, aLine );
float lBand = smoothstep( 3.20, 1.00, aLine );
float lHalo = smoothstep( 5.60, 2.60, aLine );
// Traffic weight. Everybody brakes in the same forty metres, so a
// braking zone is several times blacker than a flat-out kink, and
// the start-line launch box blacker still.
float traffic = clamp( 0.50 + vWear.y * 1.60 + vWear.x * 0.55, 0.0, 1.45 );
float lay = clamp( ( lCore * 0.60 + lBand * 0.28 + lHalo * 0.14 ) * traffic, 0.0, 1.0 );
// Deposited by tyres, not sprayed: mottle it, and stop it dead at
// the track limit.
lay *= 0.66 + 0.62 * apexFbm( vWorld.xz * 0.085 );
lay *= smoothstep( 0.55, -0.25, vWear.w );
// NEARLY NEUTRAL. Laid rubber is a black-grey and it is tempting to
// give it the blue cast fresh bitumen has, but the racing line
// covers a third of the road and the launch box covers all of it:
// a 0.05 blue lift measured as a 3.7 pp global desaturation on the
// grid frame, which is a hue regression on twenty cars' worth of
// tarmac to buy a tint nobody can see.
sampledDiffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.618, 0.621, 0.634 ), lay );
// ONLY THE CORE IS POLISHED. Rubber fills the voids where it is
// millimetres thick, which is the 2.6 m a car actually tracks over;
// out in the halo it is a stain, and the aggregate is still bare.
// Flattening the normal and the roughness across the whole 11 m
// band is a measurable loss of surface detail over a third of the
// road — it cost 12 % of the edge energy in the tv frame's road
// cells the first time this was written that way.
float polish = lCore * traffic * 0.62;
apexRough = mix( apexRough, 0.56, polish );
apexNrmTexel.xy = mix( apexNrmTexel.xy, vec2( 0.5 ), polish * 0.55 );

// ---- MARBLES AND THE DIRTY SHOULDER ----------------------------
// Shed rubber and dust sweep to the outside of the racing surface and
// stop AT the white line. Both used to be baked into vertex colour
// off ramps 0.4 m wide — narrower than the 0.42 m column pitch — so
// Gouraud interpolation turned them into a razor-straight tonal STEP
// running diagonally across the road. vWear.w is signed metres
// outboard of the track limit and is exactly linear in lateral, so
// evaluating the bands here instead is both smooth and free.
float outM = vWear.w;
float marb = smoothstep( -3.6, -1.2, outM ) * smoothstep( 0.12, -0.42, outM )
           * ( 1.0 - lay * 0.80 );
marb *= 0.45 + 0.55 * apexFbm( vWorld.xz * 0.26 );
// A MARBLE IS A PELLET, NOT A TINT. The band itself is dust and
// clippings and reads LIGHTER; the marbles are 4-8 cm shreds of
// rubber lying ON it and read black, so they need their own
// frequency or the whole thing is an airbrushed highlight. Faded
// out once a pellet is under ~3 px, since a pellet field is the
// easiest thing on the road to alias.
float pellet = smoothstep( 0.60, 0.90, apexNoise( vWorld.xz * 16.0 ) )
             * marb * ( 1.0 - smoothstep( 0.012, 0.040, apexEff ) );
sampledDiffuseColor.rgb *= vec3( 1.0 ) + marb * vec3( 0.22, 0.18, 0.08 );
sampledDiffuseColor.rgb *= 1.0 - pellet * 0.40;
apexRough = mix( apexRough, 1.0, marb * 0.85 );
// Outside the line is DIRTY asphalt — dust, marbles and clippings, a
// couple of stops down and desaturated.
float sho = smoothstep( -0.05, 0.95, outM );
sampledDiffuseColor.rgb *= mix( 1.0, 0.90, sho );

// ---- LOCK-UP STREAKS -------------------------------------------
// Every braking zone on the calendar is written on in black. Three
// candidate streaks per 9 m of a braking zone, scattered about the
// racing line, each present only ~55 % of the time; the width is
// grown by the pixel footprint so a 12 cm streak dissolves into the
// surface at range instead of aliasing into a dashed line.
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

// SPECULAR ANTI-ALIASING, DRY. weather.js does this in the wet
// branch and documents why; the dry surface needs it for the same
// reason. The bands above are metre-scale, and a long-lens broadcast
// camera views the road at 10-15 deg, which stretches one pixel's
// world footprint across the road by ~1/sin(depression). A smooth band
// integrated over that footprint hands back a single sky sample and
// reads as a painted line. Widening the lobe with the footprint keeps
// the sheen where it is resolved and folds it back into the aggregate
// where it is not.
vec2 apexFoot = fwidth( vWorld.xz );
apexRough = clamp( apexRough + clamp( length( apexFoot ) * 1.6, 0.0, 0.32 ), 0.0, 1.0 );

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
float ambientOcclusion = ( apexAO - 1.0 ) * aoMapIntensity + 1.0;
reflectedLight.indirectDiffuse *= ambientOcclusion;
#if defined( USE_ENVMAP ) && defined( STANDARD )
  float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );
  reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNV, ambientOcclusion, material.roughness );
#endif
`

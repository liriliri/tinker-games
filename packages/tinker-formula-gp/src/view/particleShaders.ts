/** Particle shader sources for smoke, dust, sparks and debris. */

export const VERT = /* glsl */ `
attribute float aSize;
attribute float aLife;      // 0 = born, 1 = dead
attribute vec3  aColour;
attribute float aSeed;
attribute vec3  aVel;
attribute float aAlpha;

uniform float uPixelScale;   // drawingBufferHeight / (2 tan(fov/2))
uniform float uStretch;      // seconds of velocity the streak spans (0 = round)
uniform vec2  uHalfRes;
uniform vec3  uCamVel;       // world m/s of the camera itself
uniform float uCamRel;       // 1 = streak along APPARENT motion, 0 = world motion
uniform float uMaxStreak;    // pixel cap on the streak (also caps sprite fill)
uniform float uMaxPx;        // 0 = unbounded; else fade the sprite out as it fills
                             // the frame, so nothing can sit ON the lens

varying float vLife;
varying vec3  vColour;
varying float vSeed;
varying float vViewZ;
varying float vRadius;
varying float vSizePx;
varying float vLenPx;
varying vec2  vDir;
varying float vAlpha;
varying float vBig;

void main() {
  vLife = aLife;
  vColour = aColour;
  vSeed = aSeed;
  vAlpha = aAlpha;
  vRadius = aSize;

  if ( aLife >= 1.0 ) {                 // parked: never rasterise
    gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
    gl_PointSize = 0.0;
    return;
  }

  float lenPx = 0.0;
  vec2 dir = vec2( 0.0, 1.0 );

#ifdef STRETCH
  // Streak along APPARENT motion, not world motion: a shutter smear is the path
  // traced across the SENSOR, so the velocity that matters is relative to the camera.
  vec3 sVel = aVel - uCamVel * uCamRel;
  vec4 mvH = modelViewMatrix * vec4( position, 1.0 );
  vec4 mvT = modelViewMatrix * vec4( position - sVel * uStretch, 1.0 );
  vec4 cH = projectionMatrix * mvH;
  vec4 cT = projectionMatrix * mvT;
  vec2 d = ( cH.xy / max( cH.w, 1e-4 ) - cT.xy / max( cT.w, 1e-4 ) ) * uHalfRes;
  lenPx = min( length( d ), uMaxStreak );
  if ( lenPx > 0.75 ) dir = d / lenPx; else lenPx = 0.0;
#endif

  // The sprite stays centred on the particle's TRUE position and the capsule is
  // ONE-SIDED inside it (see FRAG). Centring it mid-streak pushes a ground-skimming
  // spark BELOW the tarmac and the depth test eats it.
  vec4 mv = modelViewMatrix * vec4( position, 1.0 );
  vViewZ = -mv.z;
  gl_Position = projectionMatrix * mv;

  float px = aSize * uPixelScale / max( -mv.z, 0.35 );
  // SCREEN-SIZE CEILING. A world-space sprite the camera drives INTO grows without
  // bound: the measured peak shimmer sprite was 1347 px across and the measured peak
  // chip radius on 'hud' was 119 px. The ceiling is measured BEFORE the streak.
  vBig = 1.0;
  if ( uMaxPx > 0.0 ) {
    vBig = clamp( ( uMaxPx * 1.75 - px ) / ( uMaxPx * 0.75 ), 0.0, 1.0 );
    px = min( px, uMaxPx * 1.75 );
  }
#ifdef STRETCH
  px += lenPx * 2.0;
#endif
  vSizePx = clamp( px, 1.0, 1024.0 );
  vLenPx = lenPx;
  vDir = dir;
  gl_PointSize = vSizePx;
}
`

export const FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform vec2  uAtlas;        // (cols, rows)
uniform float uFadeIn;
uniform float uFadeOut;
uniform float uOpacity;
uniform float uSpin;

uniform vec3  uSunDir;       // VIEW space, fragment -> sun
uniform vec3  uSunColour;
uniform vec3  uAmbColour;
uniform vec3  uGroundColour;

uniform sampler2D uDepth;
uniform vec2  uRes;
uniform float uNear;
uniform float uFar;
uniform float uSoft;
uniform float uSoftOn;

uniform vec3  uFogColour;
uniform float uFogDensity;

uniform sampler2D uScene;
uniform float uRefract;
uniform float uTime;

varying float vLife;
varying vec3  vColour;
varying float vSeed;
varying float vViewZ;
varying float vRadius;
varying float vSizePx;
varying float vLenPx;
varying vec2  vDir;
varying float vAlpha;
varying float vBig;

float viewDepth( float d ) {
  // perspectiveDepthToViewZ, returned positive (metres in front of the eye).
  return ( uNear * uFar ) / ( uFar - ( uFar - uNear ) * d );
}

void main() {
  if ( vLife >= 1.0 ) discard;

  vec2 pc = gl_PointCoord;
  pc.y = 1.0 - pc.y;                 // POINTS coords are top-left origin
  vec2 q = pc - 0.5;

  float alpha;
  vec3  albedo = vec3( 1.0 );
  float thick = 0.0;
  float nz = 0.0;
  // How much of THIS fragment is the incandescent filament rather than its halo.
  float hotMask = 0.0;

#ifdef STRETCH
  vec2 p = q * vSizePx;
  float along  = dot( p, vDir );
  float across = dot( p, vec2( -vDir.y, vDir.x ) );
  // ONE-SIDED capsule: the head sits at the sprite centre (= the particle's real world position) and the tail runs back along -vDir (which points tail -> head).
  float L = vLenPx;
  float t = clamp( along, -L, 0.0 );
  float dist = length( vec2( along - t, across ) );
  float R = max( 0.75, ( vSizePx - 2.0 * vLenPx ) * 0.5 );
  float core = clamp( 1.0 - dist / R, 0.0, 1.0 );
  float head = clamp( 1.0 + along / max( L, 1.0 ), 0.0, 1.0 );
  // OPTICAL HALO. A 2-3 px core is a firefly and the bloom prefilter's Karis average
  // throws fireflies away. The halo radius is a LENS property, not a particle one.
  float glow = exp( -dist / clamp( R * 1.4, 1.15, 3.2 ) );
  alpha = pow( core, 1.6 ) * mix( 0.05, 1.0, head * head )
        + glow * 0.20 * mix( 0.02, 1.0, head * head );
  // COLOUR IS A FUNCTION OF RADIUS, NOT JUST OF AGE. Adding orange at the centre on
  // top of an already orange EMBER body put the chip in one flat orange band.
  hotMask = pow( core, 3.5 ) * head;
  albedo = vec3( 1.0 ) + vec3( 0.35 ) * pow( core, 8.0 ) * head;
  nz = sqrt( max( 0.0, 1.0 - min( 1.0, core ) ) );
#else
  float ang = vSeed * 6.2831853 + uSpin * vLife * ( vSeed - 0.5 ) * 5.0;
  float ca = cos( ang ), sa = sin( ang );
  vec2 r = vec2( ca * q.x - sa * q.y, sa * q.x + ca * q.y ) + 0.5;
  if ( r.x < 0.0 || r.x > 1.0 || r.y < 0.0 || r.y > 1.0 ) discard;
  float cellIdx = floor( vSeed * uAtlas.x * uAtlas.y * 0.999 );
  vec2 cell = vec2( mod( cellIdx, uAtlas.x ), floor( cellIdx / uAtlas.x ) );
  vec2 uv = ( cell + r ) / uAtlas;
  vec4 tex = texture2D( uMap, uv );
  alpha = tex.a;
  albedo = vec3( 1.0 );
  thick = tex.r;
  float rr = min( 1.0, dot( q * 2.0, q * 2.0 ) );
  nz = sqrt( 1.0 - rr );
  #ifdef CHIP
    // A chip is a solid object: alpha only anti-aliases the silhouette; it must not self-shadow like a gas.
    albedo = vec3( 0.55 + tex.r * 0.70 );
    alpha = smoothstep( 0.30, 0.62, alpha );
    thick = 0.10;
  #endif
#endif

  if ( alpha <= 0.0 ) discard;

  float fade = smoothstep( 0.0, uFadeIn, vLife ) * ( 1.0 - smoothstep( uFadeOut, 1.0, vLife ) ) * vBig;

  // --- soft particles ------------------------------------------------------
#ifdef SOFT
  if ( uSoftOn > 0.5 ) {
    float sceneD = texture2D( uDepth, gl_FragCoord.xy / uRes ).x;
    float sceneZ = viewDepth( sceneD );
    float myZ = vViewZ - nz * vRadius;
    float soft = clamp( ( sceneZ - myZ ) / uSoft, 0.0, 1.0 );
    fade *= soft * soft * ( 3.0 - 2.0 * soft );
  }
#endif

  // --- lighting ------------------------------------------------------------
#ifdef LIT
  vec3 n = vec3( q * 2.0, nz );
  float ndl = dot( n, uSunDir );
  float wrap = max( 0.0, ndl * 0.6 + 0.4 );
  float trans = pow( max( 0.0, -ndl * 0.7 + 0.3 ), 3.0 );   // sun through the puff
  float shadow = mix( 1.0, 0.30, thick );                   // dense core self-shadows
  vec3 lit = uAmbColour * ( 0.62 + 0.38 * nz )
           + uGroundColour * ( 0.30 - 0.22 * nz )
           + uSunColour * wrap * shadow
           + uSunColour * trans * 0.85 * ( 1.0 - thick * 0.55 );
  albedo *= lit;
#endif

#ifdef EMBER
  // Titanium burns white-hot then cools through orange to a deep red. The exponent is
  // > 0.5 so a chip HOLDS its white-hot phase for the first ~15% of its life.
  float k = pow( vLife, 0.90 * ( 0.72 + vSeed * 0.62 ) );
  // TITANIUM, NOT MAGNESIUM. The birth colour is 7:1 red:blue and 5.4x the bloom
  // threshold: a dragging skid stacks 100 of them additively into white ribbons.
  vec3 hot  = vec3( 9.0, 4.6, 1.3 );
  vec3 mid  = vec3( 4.4, 1.35, 0.20 );
  vec3 cool = vec3( 1.5, 0.22, 0.03 );
  vec3 body = k < 0.45 ? mix( hot, mid, k / 0.45 ) : mix( mid, cool, ( k - 0.45 ) / 0.55 );
  // WHITE-HOT CORE, ORANGE FALLOFF. Titanium leaves the plank at ~3000 K, so the
  // filament is nearly white and the orange is the cooler shell plus lens glow.
  float chill = 1.0 - smoothstep( 0.06, 0.42, vLife );
  float lum = dot( body, vec3( 0.2126, 0.7152, 0.0722 ) );
  vec3 whiteHot = mix( body, vec3( lum ), 0.86 ) * 2.5;
  albedo *= mix( body, whiteHot, hotMask * chill );
#endif

#ifdef REFRACT
  // Heat shimmer: offset the framebuffer copy through a scrolling swirl normal, in screen space.
  vec2 sub = texture2D( uMap, fract( uv * 1.6 + vec2( uTime * 0.11 + vSeed, uTime * 0.27 ) ) ).rg - 0.5;
  float amp = alpha * vAlpha * ( 1.0 - abs( vLife * 2.0 - 1.0 ) );
  vec2 suv = clamp( gl_FragCoord.xy / uRes + sub * uRefract * amp, 0.002, 0.998 );
  vec3 bg = texture2D( uScene, suv ).rgb;
  // vAlpha IS THE COMPOSITE WEIGHT, not just the offset amplitude. Compositing at
  // the swirl mask's own alpha replaced the background with a shifted copy of it.
  gl_FragColor = vec4( bg * vColour, alpha * fade * uOpacity * vAlpha );
  return;
#endif

  // --- fog -----------------------------------------------------------------
  float fogF = 1.0 - exp( -vViewZ * vViewZ * uFogDensity * uFogDensity );
#ifdef ADDITIVE
  fade *= 1.0 - fogF;
#else
  albedo = mix( albedo, uFogColour, fogF * 0.9 );
#endif

  float a = alpha * fade * uOpacity * vAlpha;
  if ( a < 0.0035 ) discard;
  gl_FragColor = vec4( albedo * vColour, a );
}
`

// -- Pool --

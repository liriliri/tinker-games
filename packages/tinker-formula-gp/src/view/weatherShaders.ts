/** Weather shader sources: wet surface, deck, rain, spray, mist and visor. */

const HASH_GLSL = /* glsl */ `
vec3 wHash3( float n ) {
  vec3 p = fract( vec3( n * 0.1031, n * 0.11369, n * 0.13787 ) );
  p += dot( p, p.yzx + 19.19 );
  return fract( vec3( ( p.x + p.y ) * p.z, ( p.x + p.z ) * p.y, ( p.y + p.z ) * p.x ) );
}
float wHash1( float n ) { return fract( sin( n * 127.1 ) * 43758.5453 ); }
`

// -- Wet-asphalt shader fragments (injected into the track material) --

export const WET_DECL = /* glsl */ `
uniform sampler2D uWetMap;
uniform vec4  uWetMapXform;     // xy = world origin, z = 1/extent, w = unused
uniform float uWetGlobal;       // 0..1 TRANSITION FADE only — see note in _applyMaterials
uniform float uWetTime;
uniform float uWetRain;         // 0..1 ripple strength
uniform vec2  uWetWind;
uniform float uWetPuddle;       // 0..1 how much standing water is allowed

float wetHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }

float wetNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  float a = wetHash( i ), b = wetHash( i + vec2( 1.0, 0.0 ) );
  float c = wetHash( i + vec2( 0.0, 1.0 ) ), d = wetHash( i + vec2( 1.0, 1.0 ) );
  return mix( mix( a, b, f.x ), mix( c, d, f.x ), f.y );
}

/**
 * Rain impact rings. Two octaves of a jittered grid of expanding, decaying
 * circular waves; returns a slope to add to the tangent normal.
 */
vec2 wetRipple( vec2 p, float t ) {
  vec2 acc = vec2( 0.0 );
  for ( int i = 0; i < 2; i ++ ) {
    float fi = float( i );
    vec2 q = p * ( 2.3 + fi * 3.1 ) + fi * 13.7;
    vec2 c = floor( q );
    vec2 f = fract( q ) - 0.5;
    float h = wetHash( c + fi * 37.0 );
    float phase = fract( t * ( 1.25 + h * 0.6 ) + h );
    float r = length( f ) + 1e-4;
    float ring = sin( r * 46.0 - phase * 46.0 );
    float env = exp( -r * 7.5 ) * ( 1.0 - phase ) * ( 1.0 - smoothstep( 0.30, 0.50, r ) );
    acc += ( f / r ) * ring * env;
  }
  return acc;
}

/** Wind-driven capillary ripple on standing water. */
vec2 wetWindRipple( vec2 p, float t, vec2 w ) {
  float a = sin( dot( p, vec2( 5.3, 2.1 ) ) + t * 4.0 + w.x * 2.0 );
  float b = sin( dot( p, vec2( -1.9, 6.1 ) ) + t * 5.3 + w.y * 2.0 );
  float c = sin( dot( p, vec2( 8.7, -7.3 ) ) * 0.5 + t * 2.7 );
  return vec2( a * 0.55 + c * 0.25, b * 0.55 - c * 0.25 );
}
`

/**
 * The body. Runs after `metalnessmap_fragment`, so `diffuseColor`,
 * `roughnessFactor` and `apexNrmTexel` are all live, and `normal_fragment_maps`
 * has not consumed the normal yet.
 */
export const WET_BODY = /* glsl */ `
  if ( uWetGlobal > 0.001 ) {
    vec2 wuv = ( vWorld.xz - uWetMapXform.xy ) * uWetMapXform.z;
    vec4 wm = texture2D( uWetMap, wuv );
    float mask = wm.a;
    float water = wm.r * mask * uWetGlobal;    // 0..1 film depth
    float basin = wm.g;                        // static low-point potential
    float rubberZone = wm.b * mask;            // braking zones + the laid racing line

    // Laid rubber is BLACKER THAN THE AGGREGATE whether it is wet or not. Applying
    // this outside the film branch is what makes the drying line legible from both
    // directions — a pale dry strip on a dark wet track, and a dark strip on a pale
    // dry one.
    diffuseColor.rgb *= 1.0 - 0.20 * rubberZone;
    roughnessFactor *= 1.0 - 0.13 * rubberZone;

    // Puddle shape: the basin map says WHERE water can gather, two octaves of world
    // noise give it an irregular shoreline, and the depth says whether there is any.
    float shore = wetNoise( vWorld.xz * 0.42 ) * 0.62 + wetNoise( vWorld.xz * 1.35 ) * 0.38;
    float fill = smoothstep( 0.16, 0.62, water * ( 0.55 + basin ) );
    float puddle = smoothstep( 0.40, 0.88, basin * ( 0.62 + shore * 0.76 ) ) * fill * uWetPuddle;

    // THE WORLD-SPACE FOOTPRINT OF THIS PIXEL, in metres. Every high-frequency term
    // below has to be faded out against it. The ripple field has a 0.19-0.43 m
    // wavelength, so from a broadcast camera 120 m away — one pixel covering a
    // quarter of a metre — it aliases into a stationary diagonal moire that reads,
    // very convincingly, as DRY AGGREGATE.
    vec2 foot = fwidth( vWorld.xz );
    float footLen = length( foot );
    float sharp = 1.0 - smoothstep( 0.035, 0.30, footLen );

    // A wet surface is a thin water film over the aggregate: the film kills the
    // diffuse albedo far more than it changes the specular F0. A tenth of a
    // millimetre is enough. Dry asphalt is ~0.11 albedo, soaked ~0.05, and that
    // near-black base is what lets the reflected sky read as a reflection.
    float film = smoothstep( 0.012, 0.17, water );
    float darken = mix( 1.0, 0.55, film ) * mix( 1.0, 0.80, rubberZone * film );
    diffuseColor.rgb *= darken;
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.0295, 0.0316, 0.0352 ), puddle * 0.88 );

    // Roughness collapses: 1.0 aggregate -> ~0.11 sheen -> ~0.04 open water.
    roughnessFactor = mix( roughnessFactor, 0.155, film * 0.96 );
    roughnessFactor = mix( roughnessFactor, 0.065, puddle );

    // The aggregate normal floods flat. Full flattening at distance too.
    apexNrmTexel.xy = mix( apexNrmTexel.xy, vec2( 0.5 ),
      min( 1.0, film * mix( 1.0, 0.92, sharp ) + puddle * 0.08 ) );

    // Surface disturbance: rain rings everywhere there is a film, wind chop on open
    // water only. Both are faded against the pixel footprint.
    vec2 dist = wetRipple( vWorld.xz, uWetTime ) * ( 0.020 * uWetRain * ( film * 0.40 + puddle * 0.60 ) );
    dist += wetWindRipple( vWorld.xz, uWetTime, uWetWind ) * ( 0.007 * puddle * clamp( length( uWetWind ) * 0.09, 0.0, 1.4 ) );
    apexNrmTexel.xy += dist * sharp;

    // Standing water is dielectric; nudge the specular toward water's own F0.
    metalnessFactor = mix( metalnessFactor, 0.0, film );

    // SPECULAR ANTI-ALIASING. A 0.04-roughness lobe over a normal map that still
    // varies per pixel is a glitter generator, and at grazing angles one texel
    // covers metres. Widen the lobe with the world-space footprint so the
    // highlight stays a sheen instead of dissolving into salt and pepper.
    float aa = clamp( footLen * 0.055, 0.0, 0.20 );
    roughnessFactor = clamp( roughnessFactor + aa * ( film * 0.7 + puddle * 0.3 ), 0.03, 1.0 );
  }
`

// -- Overcast stratus deck --

export const DECK_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * vec4( mat3( modelViewMatrix ) * position, 1.0 );
  gl_Position = p.xyww;
}
`

/**
 * WHY THIS EXISTS.
 *
 * `sky.js` raymarches a single-scattering cumulus layer. That is exactly right
 * for a cumulus and exactly wrong for a nimbostratus deck, where essentially
 * everything you see has scattered many times inside two kilometres of cloud
 * before leaving the base: at full coverage Beer's law takes the direct term to
 * zero, leaving a deck DARKER than the clear sky it replaced. A wet race day is
 * the opposite — the ceiling is the brightest thing in frame.
 *
 * So the deck is its own surface, authored in absolute radiance against the same
 * calibration everything else uses: ~0.30-0.55 scene-referred, comfortably under
 * the 1.25 bloom threshold. It is added to the PMREM scene as well as the render
 * scene, so the ambient light comes from the ceiling that is actually above it.
 */
export const DECK_FRAG = /* glsl */ `
precision highp float;
varying vec3 vDir;

uniform vec3  uColour;
uniform float uAmount;
uniform float uBase;
uniform vec3  uSunDir;
uniform vec2  uDrift;
uniform float uBreak;      // 0 = solid nimbostratus, 1 = broken/ragged

float dHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float dNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( dHash( i ), dHash( i + vec2( 1.0, 0.0 ) ), f.x ),
              mix( dHash( i + vec2( 0.0, 1.0 ) ), dHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
float dFbm( vec2 p ) {
  float a = 0.5, s = 0.0;
  for ( int i = 0; i < 5; i ++ ) { s += dNoise( p ) * a; p = p * 2.04 + 11.3; a *= 0.5; }
  return s;
}

void main() {
  vec3 d = normalize( vDir );
  if ( d.y <= 0.002 ) { gl_FragColor = vec4( 0.0 ); return; }

  // Where this ray pierces the cloud base, in metres. The 1/y makes the
  // texture converge at the horizon exactly like a real ceiling does.
  vec2 q = ( d.xz / d.y ) * uBase * 0.0032 + uDrift;
  // Sheared along the wind: stratus is drawn out into bands, not popcorn.
  vec2 qs = vec2( q.x * 0.42, q.y * 1.5 );
  float n = dFbm( qs * 0.40 ) * 0.58 + dFbm( qs * 1.7 + 7.0 ) * 0.42;

  // Brightness across the ceiling.
  //
  // This used to run mix(0.52, 1.06, up) — DARK at the horizon, which is the
  // wrong way round: in an establishing shot the ceiling rendered as a dark grey
  // band directly above a bright hazy skyline. A real nimbostratus base gets
  // BRIGHTER toward the horizon — the ray traverses far more of it and far more
  // of the scattering haze underneath — so it converges to the same pale value
  // the distant landscape does. The deck is drawn with fog off (it is at infinity),
  // so it has to bring its own horizon convergence.
  // 0.86 -> 1.02 rather than a full horizon lift: pushing that end to 1.12
  // measured out at tv p50 0.651 / p90 0.758 against 0.628 / 0.721 here.
  float up = smoothstep( 0.0, 0.40, d.y );
  float grad = mix( 0.86, 1.02, up );

  // The bright patch where the sun sits behind the ceiling.
  float sunDot = max( dot( d, uSunDir ), 0.0 );
  float glow = pow( sunDot, 5.0 ) * 0.55 + pow( sunDot, 24.0 ) * 0.9;

  vec3 col = uColour * grad * ( 0.74 + 0.52 * n ) * ( 1.0 + glow );

  // Ragged base: broken cloud lets the sky behind show through.
  float hole = smoothstep( 0.34, 0.78, n );
  float a = uAmount * mix( 1.0, hole, uBreak );
  /**
   * THE FADE OFF THE HORIZON HAS TO BE NARROW.
   *
   * Widening it so the ceiling melts gently into the haze makes things much
   * worse: whatever this deck does NOT cover, the sky's own raymarched cloud
   * layer shows through, and at storm coverage Beer's law takes that layer to
   * nearly black near the horizon. A wide fade paints a dark band along the
   * skyline, with the aerial perspective simultaneously fading distant
   * buildings to a pale haze IN FRONT of it: white towers cut into a black sky.
   *
   * So the deck covers essentially all the way down and only releases in the last
   * fraction of a degree, where the horizon geometry has taken over anyway.
   */
  a *= smoothstep( 0.0, 0.022, d.y );

  gl_FragColor = vec4( col, clamp( a, 0.0, 1.0 ) );
}
`

// -- Rain --

export const RAIN_VERT = /* glsl */ `
attribute vec2 aCorner;      // x = 0..1 along the streak, y = -1..1 across
attribute float aSeed;
attribute float aShell;      // 0 near, 1 mid, 2 far

uniform vec3  uCamPos;
uniform vec3  uCamVel;
uniform vec3  uWind;
uniform float uTime;
uniform float uFall;
uniform float uShutter;      // seconds of streak
uniform float uMaxStreak;    // metres, hard cap on the swept segment
uniform float uAspect;
uniform float uWidthPx;      // half width at 1 m, in NDC*metres
uniform vec3  uShellSize;    // horizontal box size per shell
uniform float uBoxHeight;
uniform float uDensity;      // 0..1 — instances above this fraction are culled

varying float vAlpha;
varying float vAcross;
varying float vAlong;

${HASH_GLSL}

void main() {
  vec3 h = wHash3( aSeed );
  float shellF = aShell;
  float S = shellF < 0.5 ? uShellSize.x : ( shellF < 1.5 ? uShellSize.y : uShellSize.z );

  // Cull by density without changing the buffer: collapse the quad.
  float keep = step( wHash1( aSeed * 3.77 ), uDensity );

  float fall = uFall * ( 0.78 + h.z * 0.44 );
  float H = uBoxHeight;

  // Horizontal: a static random offset advected by the wind, wrapped into a
  // box that follows the camera. Vertical: a sawtooth so drops recycle.
  vec2 xz = vec2( h.x, h.z ) * S + uWind.xz * uTime;
  float y = H * fract( h.y - uTime * fall / H );

  vec3 p;
  p.x = mod( xz.x - uCamPos.x + 0.5 * S, S ) - 0.5 * S + uCamPos.x;
  p.z = mod( xz.y - uCamPos.z + 0.5 * S, S ) - 0.5 * S + uCamPos.z;
  p.y = y + uCamPos.y - H * 0.34;

  // Streak = the world-space segment the drop sweeps during the shutter, RELATIVE
  // TO THE CAMERA. This is what makes rain rake backwards as the car accelerates.
  vec3 vel = vec3( uWind.x, -fall, uWind.z ) - uCamVel;
  // A 200 km/h chase camera turns an unclamped shutter smear into hyperspace.
  // Real onboard rain streaks read as 20-60 cm of travel, so clamp the SEGMENT
  // rather than the shutter.
  vec3 seg = vel * uShutter;
  float segLen = length( seg );
  seg *= min( 1.0, uMaxStreak / max( segLen, 1e-4 ) );
  vec3 p1 = p + seg;

  vec4 c0 = projectionMatrix * modelViewMatrix * vec4( p, 1.0 );
  vec4 c1 = projectionMatrix * modelViewMatrix * vec4( p1, 1.0 );

  // Behind-camera guard: both endpoints must be in front.
  float valid = step( 0.05, c0.w ) * step( 0.05, c1.w ) * keep;

  vec2 s0 = c0.xy / max( c0.w, 1e-3 );
  vec2 s1 = c1.xy / max( c1.w, 1e-3 );
  vec2 d = ( s1 - s0 ) * vec2( uAspect, 1.0 );
  float L = length( d );
  vec2 dir = L > 1e-5 ? d / L : vec2( 0.0, -1.0 );
  vec2 nrm = vec2( -dir.y, dir.x );

  vec4 c = mix( c0, c1, aCorner.x );
  float dist = max( c.w, 0.3 );
  float halfW = clamp( uWidthPx / dist, 0.0007, 0.010 ) * ( shellF < 0.5 ? 1.35 : 1.0 );
  vec2 off = nrm * halfW * aCorner.y;
  off.x /= uAspect;

  // Culled / behind-camera instances are parked off screen rather than
  // collapsed to w = 0, which would rasterise as NaN on some drivers.
  gl_Position = valid > 0.5
    ? vec4( c.xy + off * c.w, c.z, c.w )
    : vec4( 4.0, 4.0, 4.0, 1.0 );

  // Fade out very close drops (they would be a smear across the lens), far
  // ones, and drops whose streak is too short to read.
  float near = smoothstep( 0.9, 3.2, dist );
  float far = 1.0 - smoothstep( 0.34 * S, 0.55 * S, dist );
  float lenFade = smoothstep( 0.004, 0.03, L );
  vAlpha = near * far * lenFade * ( 0.62 + h.z * 0.38 ) * valid;
  vAcross = aCorner.y;
  vAlong = aCorner.x;
}
`

export const RAIN_FRAG = /* glsl */ `
uniform vec3 uColour;
uniform float uOpacity;
varying float vAlpha;
varying float vAcross;
varying float vAlong;
void main() {
  float a = 1.0 - vAcross * vAcross;                       // soft across
  a *= smoothstep( 0.0, 0.16, vAlong ) * ( 1.0 - smoothstep( 0.72, 1.0, vAlong ) );
  gl_FragColor = vec4( uColour, a * vAlpha * uOpacity );
}
`

// -- Spray (rooster tail + splash) --

export const SPRAY_VERT = /* glsl */ `
attribute vec2 aCorner;
attribute vec3 aPos;
attribute vec4 aData;        // x = radius, y = alpha, z = seed, w = flatten
uniform float uPixelClamp;
varying vec2 vUv;
varying float vAlpha;
varying float vSeed;
varying vec3 vView;
void main() {
  float r = aData.x;
  vec4 mv = modelViewMatrix * vec4( aPos, 1.0 );
  float depth = -mv.z;
  // Flat splash crowns lie on the ground; plume puffs are camera-facing.
  vec2 c = aCorner * r;
  mv.xy += c;
  mv.z += aData.w * c.y;
  gl_Position = projectionMatrix * mv;
  vUv = aCorner;
  // Fade the sprites that are ON the lens. Now that the plume is entrained and
  // travels with the car, a chase camera sits inside it, and a single 2 m puff half
  // a metre from the eye is a full-screen grey card that both hides the car and
  // pops in and out as it crosses the near plane.
  //
  // The window is 1.1-4.6 m rather than 0.45-2.6 m because measurement showed the
  // wet chase frames had lost every black (p05 rose from 0.07 dry to 0.39-0.45
  // wet). A plume the camera is inside of reads as a lens smear, not as weather.
  vAlpha = aData.y * smoothstep( 1.1, 4.6, depth );
  vSeed = aData.z;
  vView = mv.xyz;
}
`

export const SPRAY_FRAG = /* glsl */ `
uniform vec3 uSunColour;
uniform vec3 uSkyColour;
uniform vec3 uSunDirView;
uniform float uOpacity;
varying vec2 vUv;
varying float vAlpha;
varying float vSeed;
varying vec3 vView;

float sHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float sNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  float a = sHash( i ), b = sHash( i + vec2( 1.0, 0.0 ) );
  float c = sHash( i + vec2( 0.0, 1.0 ) ), d = sHash( i + vec2( 1.0, 1.0 ) );
  return mix( mix( a, b, f.x ), mix( c, d, f.x ), f.y );
}

void main() {
  float r2 = dot( vUv, vUv );
  if ( r2 > 1.0 ) discard;

  // NO HARD EDGE ANYWHERE. Thresholding the radius against a noise field gives
  // every sprite a crisp, lumpy rim, and a plume built from a few hundred crisp
  // lumpy rims reads as a few hundred lumps. The density profile must MULTIPLY a
  // noise field rather than be clipped by it, so overlapping sprites integrate
  // into one continuous mass.
  float ang = vSeed * 6.2831;
  float ca = cos( ang ), sa = sin( ang );
  vec2 nq = vec2( vUv.x * ca - vUv.y * sa, vUv.x * sa + vUv.y * ca );
  float n = sNoise( nq * 2.1 + vSeed * 31.0 ) * 0.58 + sNoise( nq * 5.3 + vSeed * 11.0 ) * 0.42;
  float core = ( 1.0 - r2 ) * ( 1.0 - r2 );          // C1-smooth, zero slope at the rim
  float a = core * ( 0.34 + 1.32 * n );

  // Water droplets scatter strongly forward: a plume between the camera and
  // the sun lights up. uSunDirView points from the fragment toward the sun.
  vec3 vdir = normalize( -vView );
  float mu = dot( vdir, -uSunDirView );
  float g = 0.55;
  float hg = ( 1.0 - g * g ) / pow( max( 1.0 + g * g - 2.0 * g * mu, 1e-3 ), 1.5 );
  vec3 col = uSkyColour + uSunColour * ( 0.22 + 0.30 * clamp( hg, 0.0, 3.2 ) );

  // Self-shadowing: the interior of a plume is darker than its rim because the
  // ambient light has to get through the droplets in front of it. Cheap stand-in
  // — the thicker the sprite is here, the less sky reaches this point.
  col *= 1.0 - 0.30 * core;

  gl_FragColor = vec4( col, a * vAlpha * uOpacity );
}
`

// -- Mist banks --

export const MIST_VERT = /* glsl */ `
attribute vec2 aCorner;
attribute vec4 aBank;        // xyz = anchor, w = half length
attribute vec3 aParam;       // x = height, y = seed, z = phase
uniform float uTime;
uniform vec3 uWindXZ;
varying vec2 vUv;
varying float vSeed;
varying float vDepth;
void main() {
  vec3 anchor = aBank.xyz;
  anchor.xz += uWindXZ.xz * uTime;
  // Cylindrical billboard: rotate about Y to face the camera.
  vec3 toCam = cameraPosition - anchor;
  vec2 f = normalize( vec2( toCam.x, toCam.z ) + 1e-4 );
  vec3 right = vec3( -f.y, 0.0, f.x );
  vec3 p = anchor + right * ( aCorner.x * aBank.w ) + vec3( 0.0, aCorner.y * aParam.x, 0.0 );
  vec4 mv = modelViewMatrix * vec4( p, 1.0 );
  gl_Position = projectionMatrix * mv;
  vUv = aCorner;
  vSeed = aParam.y;
  vDepth = -mv.z;
}
`

export const MIST_FRAG = /* glsl */ `
uniform vec3 uColour;
uniform float uOpacity;
uniform float uTime;
varying vec2 vUv;
varying float vSeed;
varying float vDepth;
float mHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float mNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mHash( i ), mHash( i + vec2( 1.0, 0.0 ) ), f.x ),
              mix( mHash( i + vec2( 0.0, 1.0 ) ), mHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
void main() {
  vec2 q = vec2( vUv.x * 3.4 + vSeed * 17.0 + uTime * 0.035, vUv.y * 1.6 + vSeed * 5.0 );
  float n = mNoise( q ) * 0.55 + mNoise( q * 2.7 ) * 0.30 + mNoise( q * 6.3 ) * 0.15;
  // EVERY EDGE OF THE QUAD MUST REACH ZERO SMOOTHLY. The old shaping multiplied an
  // inverted smoothstep over y by a bare 1 - abs(x), which is still 1.0 at the
  // bottom edge, so a bank showed its own straight lower boundary.
  float fadeY = smoothstep( -1.0, -0.72, vUv.y ) * ( 1.0 - smoothstep( -0.30, 1.0, vUv.y ) );
  float fadeX = 1.0 - smoothstep( 0.10, 1.0, abs( vUv.x ) );
  float body = fadeY * fadeX * fadeX;
  float a = clamp( body * ( n * 1.85 - 0.34 ), 0.0, 1.0 );
  a *= smoothstep( 25.0, 110.0, vDepth ) * ( 1.0 - smoothstep( 380.0, 820.0, vDepth ) );
  gl_FragColor = vec4( uColour, a * uOpacity );
}
`

// -- Visor / windscreen droplets --

export const VISOR_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4( position.xy, 0.0, 1.0 );
}
`

export const VISOR_FRAG = /* glsl */ `
uniform float uTime;
uniform float uAmount;       // 0..1 how many drops are on the visor
uniform float uSpeed01;      // 0..1 car speed — drops streak upward with airflow
uniform float uAspect;
uniform vec3  uSkyColour;
uniform vec3  uSunColour;
varying vec2 vUv;

float vHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
vec2 vHash2( vec2 p ) {
  return fract( sin( vec2( dot( p, vec2( 127.1, 311.7 ) ), dot( p, vec2( 269.5, 183.3 ) ) ) ) * 43758.5453 );
}

/** One layer of beaded droplets on a jittered grid. Returns (mask, slope.x, slope.y). */
vec3 dropLayer( vec2 uv, float scale, float seed, float t, float streak ) {
  vec2 q = uv * scale + seed;
  vec2 cell = floor( q );
  vec3 best = vec3( 0.0 );
  for ( int j = -1; j <= 1; j ++ ) {
    for ( int i = -1; i <= 1; i ++ ) {
      vec2 c = cell + vec2( float( i ), float( j ) );
      vec2 r = vHash2( c + seed );
      float alive = step( 0.42, vHash( c * 1.7 + seed ) );
      // Drops crawl UP the visor: the airflow over an open cockpit drags them
      // against gravity, which is exactly what a helmet cam shows.
      float trav = fract( r.y + t * ( 0.05 + streak * 0.9 ) * ( 0.4 + r.x ) );
      vec2 pos = c + vec2( r.x, trav );
      vec2 d = q - pos;
      float rad = ( 0.13 + r.x * 0.20 ) * ( 1.0 - streak * 0.25 );
      // Stretch into a tail behind the direction of travel.
      d.y *= 1.0 / ( 1.0 + streak * 2.6 * step( 0.0, -d.y ) );
      float len = length( d );
      float m = smoothstep( rad, rad * 0.42, len ) * alive;
      if ( m > best.x ) best = vec3( m, d / max( len, 1e-4 ) );
    }
  }
  return best;
}

void main() {
  vec2 uv = vec2( vUv.x * uAspect, vUv.y );
  float t = uTime;

  vec3 a = dropLayer( uv, 11.0, 0.0, t, uSpeed01 );
  vec3 b = dropLayer( uv, 21.0, 4.7, t * 1.35, uSpeed01 );
  float m = max( a.x, b.x * 0.8 );
  vec2 slope = a.x > b.x ? a.yz : b.yz;

  // A drop is a tiny lens: bright where it gathers the sky, dark at the rim,
  // with a hot specular pip toward the light.
  float rim = smoothstep( 0.25, 0.95, m );
  float lens = smoothstep( 0.05, 0.75, m );
  float spec = pow( clamp( dot( slope, normalize( vec2( -0.55, 0.83 ) ) ), 0.0, 1.0 ), 8.0 ) * lens;

  vec3 col = uSkyColour * ( 0.55 + lens * 1.05 ) + uSunColour * spec * 0.55;
  float alpha = ( lens * 0.68 + rim * 0.22 ) * uAmount;

  // Edge of the visor aperture — keep the centre of frame readable.
  float edge = smoothstep( 0.05, 0.55, length( ( vUv - 0.5 ) * vec2( 1.25, 1.0 ) ) );
  alpha *= 0.30 + 0.70 * edge;

  gl_FragColor = vec4( col, clamp( alpha, 0.0, 0.92 ) );
}
`

// -- Weather --

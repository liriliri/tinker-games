/** Post stack shader sources and the shared GLSL chunks they build on. */

export const QUAD_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }
`

/** Depth helpers shared by AO-aware passes. */
const DEPTH_GLSL = /* glsl */ `
  uniform sampler2D tDepth;
  uniform float uNear;
  uniform float uFar;
  float rawDepth( vec2 uv ) { return texture( tDepth, uv ).x; }
  float linearDepth( vec2 uv ) {
    float d = texture( tDepth, uv ).x * 2.0 - 1.0;
    return ( 2.0 * uNear * uFar ) / ( uFar + uNear - d * ( uFar - uNear ) );
  }
`

/**
 * ACES fitted (Stephen Hill). The three.js built-in is the cheaper Narkowicz
 * curve; the fitted RRT/ODT keeps highlight hue and desaturates hot pixels the
 * way a film print does, which is most of the broadcast feel.
 */
const ACES_GLSL = /* glsl */ `
  const mat3 ACES_IN = mat3(
    0.59719, 0.07600, 0.02840,
    0.35458, 0.90834, 0.13383,
    0.04823, 0.01566, 0.83777 );
  const mat3 ACES_OUT = mat3(
     1.60475, -0.10208, -0.00327,
    -0.53108,  1.10813, -0.07276,
    -0.07367, -0.00605,  1.07602 );
  vec3 rrtOdtFit( vec3 v ) {
    vec3 a = v * ( v + 0.0245786 ) - 0.000090537;
    vec3 b = v * ( 0.983729 * v + 0.4329510 ) + 0.238081;
    return a / b;
  }
  vec3 acesFitted( vec3 c ) {
    c = ACES_IN * c;
    c = rrtOdtFit( c );
    return max( ACES_OUT * c, vec3( 0.0 ) );
  }
`

const LUMA_GLSL = /* glsl */ `
  float luma( vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }
`

export const GBUFFER_VERT = /* glsl */ `
  uniform mat4 uPrevModelMatrix;
  uniform mat4 uCurrViewProj;
  uniform mat4 uPrevViewProj;
  varying vec3 vViewNormal;
  varying vec4 vCurrClip;
  varying vec4 vPrevClip;
  varying vec2 vMaskUv;

  void main() {
    vec4 objectPos = vec4( position, 1.0 );
    vec3 objectNormal = normal;
    #ifdef USE_INSTANCING
      objectPos = instanceMatrix * objectPos;
      objectNormal = mat3( instanceMatrix ) * objectNormal;
    #endif
    vec4 world = modelMatrix * objectPos;
    vec4 prevWorld = uPrevModelMatrix * objectPos;

    vViewNormal = normalize( normalMatrix * objectNormal );
    // Unjittered clip positions: the TAA jitter must not leak into velocity.
    vCurrClip = uCurrViewProj * world;
    vPrevClip = uPrevViewProj * prevWorld;
    vMaskUv = uv;

    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

export const GBUFFER_FRAG = /* glsl */ `
  layout(location = 0) out vec4 gNormal;
  layout(location = 1) out vec4 gVelocity;

  varying vec3 vViewNormal;
  varying vec4 vCurrClip;
  varying vec4 vPrevClip;
  varying vec2 vMaskUv;

  #ifdef USE_MASK
    uniform sampler2D tMask;
    uniform float uAlphaTest;
  #endif

  void main() {
    #ifdef USE_MASK
      if ( texture( tMask, vMaskUv ).a < uAlphaTest ) discard;
    #endif
    vec3 n = normalize( vViewNormal );
    if ( ! gl_FrontFacing ) n = -n;
    gNormal = vec4( n * 0.5 + 0.5, 1.0 );

    vec2 curr = vCurrClip.xy / max( vCurrClip.w, 1e-6 );
    vec2 prev = vPrevClip.xy / max( vPrevClip.w, 1e-6 );
    gVelocity = vec4( ( curr - prev ) * 0.5, 0.0, 1.0 );
  }
`

export const RESOLVE_FRAG = /* glsl */ `
  uniform sampler2D tCurrent;
  uniform sampler2D tHistory;
  uniform sampler2D tVelocity;
  uniform sampler2D tAO;
  uniform sampler2D tNormal;
  uniform vec2  uTexel;
  uniform float uBlend;       // 0 = no history (TAA off)
  uniform float uAO;          // AO intensity
  uniform float uClampScale;  // variance clip gamma
  uniform vec2  uProjXY;      // tan(fov/2) * aspect, tan(fov/2)
  uniform float uContactRadius;    // metres
  uniform float uContactStrength;
  uniform float uContactMaxPx;
  uniform float uContactFar;       // metres; past this the gap is sub-pixel
  uniform float uShadowGuard;      // how much AO is held back in the deep shadows
  uniform float uDither;           // per-frame rotation for the contact spiral
  uniform mat4  uInvViewProj;      // unjittered, this frame
  uniform mat4  uPrevVP;           // unjittered, last frame
  uniform vec3  uCamPos;
  varying vec2 vUv;
  ${DEPTH_GLSL}
  ${LUMA_GLSL}

  vec3 viewPos( vec2 uv, float z ) { return vec3( ( uv * 2.0 - 1.0 ) * uProjXY * z, -z ); }

  /**
   * The sky mesh is excluded from the G-buffer (a 128-step cloud march is too
   * costly to run twice), so sky pixels read a cleared velocity of exactly 0.
   * Under a yawing camera that pins the cumulus to the screen and smears it
   * ~200 px. A point at infinity needs no depth: project the view ray pushed
   * 100 km out with the previous view-projection; only camera rotation
   * survives at that distance.
   */
  vec2 skyVelocity( vec2 uv ) {
    vec4 h = uInvViewProj * vec4( uv * 2.0 - 1.0, 1.0, 1.0 );
    vec3 dir = normalize( h.xyz / h.w - uCamPos );
    vec4 p = uPrevVP * vec4( uCamPos + dir * 1.0e5, 1.0 );
    return ( ( uv * 2.0 - 1.0 ) - p.xy / max( abs( p.w ), 1e-6 ) * sign( p.w ) ) * 0.5;
  }

  /**
   * CONTACT OCCLUSION — Alchemy AO (McGuire 2011), 8 taps, ~0.3 m.
   * GTAO runs at 0.9 m, the wrong scale for the 50-70 mm gap under an F1
   * floor: it averages the gap into a broad ambient term and the car reads as
   * a sticker. A second 8-tap pass at a tenth of the radius is the cheapest
   * grounding cue there is. It runs in the RESOLVE, before the near-field
   * smear, so the shadow smears with the road instead of being erased by it.
   */
  float contactAO( vec2 uv, float zC, float dither ) {
    float R = uContactRadius;
    float radPx = R / ( max( zC, 0.2 ) * max( uProjXY.y, 1e-4 ) ) * 0.5 / uTexel.y;
    // The screen radius is capped and the world radius follows it down: 0.30 m
    // lands on ~47 px at the 7 m a chase camera sits from the floor but on
    // 800 px at the 0.35 m a cockpit camera sits from the gloves, where it
    // stops being a contact term and crushes the whole near field.
    if ( radPx > uContactMaxPx ) { R *= uContactMaxPx / radPx; radPx = uContactMaxPx; }
    if ( radPx < 2.0 ) return 1.0;
    vec3 nV = texture( tNormal, uv ).xyz * 2.0 - 1.0;
    if ( dot( nV, nV ) < 0.1 ) return 1.0;      // sky / cleared g-buffer
    nV = normalize( nV );
    vec3 pC = viewPos( uv, zC );
    float occ = 0.0;
    const float GA = 2.39996323;
    for ( int i = 0; i < 8; i++ ) {
      float t = ( float( i ) + 0.5 ) / 8.0;
      float a = ( float( i ) + dither ) * GA;
      vec2 o = vec2( cos( a ), sin( a ) ) * ( radPx * sqrt( t ) ) * uTexel;
      float zS = linearDepth( uv + o );
      vec3 v = viewPos( uv + o, zS ) - pC;
      float vv = dot( v, v );
      // World-distance falloff, so a far occluder found at a near screen offset contributes nothing.
      float fall = clamp( 1.0 - vv / ( R * R ), 0.0, 1.0 );
      occ += fall * max( 0.0, dot( v, nV ) - 0.02 * zC ) / ( vv + 0.02 );
    }
    return clamp( 1.0 - uContactStrength * occ * 0.125, 0.0, 1.0 );
  }

  // Tone-mapped-space weighting keeps a single hot pixel from strobing.
  vec3 tm( vec3 c ) { return c / ( 1.0 + luma( c ) ); }
  vec3 untm( vec3 c ) { return c / max( 1.0 - luma( c ), 1e-4 ); }

  /**
   * HISTORY IS FETCHED WITH A CATMULL-ROM KERNEL, NOT bilinear.
   * A bilinear fetch low-passes the accumulator every frame; at a 0.90 blend
   * that is ~10 generations of blur deep. Measured on chase, the car region
   * mean gradient fell 9.51 -> 7.53, a 21% loss of edge energy on the
   * subject. The 5-tap Catmull-Rom collapse has a sharpening lobe that
   * cancels it without ringing. The taps are normalised by their own weight
   * sum, or the dropped corner taps darken the history ~2% per frame into a
   * vignette-shaped luma sag.
   */
  vec3 sampleHistory( vec2 uv ) {
    vec2 texSize = 1.0 / uTexel;
    vec2 sp = uv * texSize;
    vec2 tc1 = floor( sp - 0.5 ) + 0.5;
    vec2 f = sp - tc1;
    vec2 w0 = f * ( -0.5 + f * ( 1.0 - 0.5 * f ) );
    vec2 w1 = 1.0 + f * f * ( -2.5 + 1.5 * f );
    vec2 w2 = f * ( 0.5 + f * ( 2.0 - 1.5 * f ) );
    vec2 w3 = f * f * ( -0.5 + 0.5 * f );
    vec2 w12 = w1 + w2;
    vec2 tc0 = ( tc1 - 1.0 ) * uTexel;
    vec2 tc3 = ( tc1 + 2.0 ) * uTexel;
    vec2 tc12 = ( tc1 + w2 / max( w12, vec2( 1e-5 ) ) ) * uTexel;

    float k0 = w12.x * w0.y;
    float k1 = w0.x  * w12.y;
    float k2 = w12.x * w12.y;
    float k3 = w3.x  * w12.y;
    float k4 = w12.x * w3.y;
    vec3 c = texture( tHistory, vec2( tc12.x, tc0.y  ) ).rgb * k0
           + texture( tHistory, vec2( tc0.x,  tc12.y ) ).rgb * k1
           + texture( tHistory, vec2( tc12.x, tc12.y ) ).rgb * k2
           + texture( tHistory, vec2( tc3.x,  tc12.y ) ).rgb * k3
           + texture( tHistory, vec2( tc12.x, tc3.y  ) ).rgb * k4;
    return max( c / ( k0 + k1 + k2 + k3 + k4 ), vec3( 0.0 ) );
  }

  void main() {
    vec3 c = texture( tCurrent, vUv ).rgb;

    /*
     * AO IS FOLDED INTO THE NEIGHBOURHOOD, NOT JUST INTO THE CENTRE PIXEL.
     * The variance clip builds its bounds from the raw scene while the history
     * it clips carries last frame AO, so an occluded pixel looked like a
     * rejected sample and TAA stopped accumulating AO altogether.
     */
    float aoT = 1.0;
    #ifdef USE_AO
      aoT = texture( tAO, vUv ).r;
    #endif
    #ifdef USE_CONTACT
      float zAO = linearDepth( vUv );
      if ( zAO < uContactFar ) aoT = min( aoT, contactAO( vUv, zAO, uDither ) );
    #endif

    // AO NEVER DEEPENS AN ALREADY-BLACK PIXEL: occlusion bounds incoming
    // ambient light, and multiplying a face that receives almost none is how a
    // sunlit wing and diffuser collapse into one form-free slab.
    float aoMul = mix( 1.0, aoT, uAO * mix( uShadowGuard, 1.0, smoothstep( 0.012, 0.11, luma( c ) ) ) );
    c *= aoMul;

    if ( uBlend <= 0.001 ) { gl_FragColor = vec4( c, 1.0 ); return; }

    // Velocity dilation: take the motion of the closest fragment in a cross,
    // so silhouettes drag their own velocity rather than the background's.
    vec2 vel = texture( tVelocity, vUv ).xy;
    float dBest = rawDepth( vUv );
    vec2 off[ 4 ];
    off[ 0 ] = vec2( -uTexel.x, -uTexel.y );
    off[ 1 ] = vec2(  uTexel.x, -uTexel.y );
    off[ 2 ] = vec2( -uTexel.x,  uTexel.y );
    off[ 3 ] = vec2(  uTexel.x,  uTexel.y );
    for ( int i = 0; i < 4; i++ ) {
      vec2 u = vUv + off[ i ];
      float d = rawDepth( u );
      if ( d < dBest ) { dBest = d; vel = texture( tVelocity, u ).xy; }
    }

    // Sky pixels are at the cleared far plane and carry no velocity of their own.
    if ( dBest >= 0.999999 ) vel = skyVelocity( vUv );

    vec2 prevUv = vUv - vel;
    if ( prevUv.x < 0.0 || prevUv.x > 1.0 || prevUv.y < 0.0 || prevUv.y > 1.0 ) {
      gl_FragColor = vec4( c, 1.0 );
      return;
    }

    // 3x3 neighbourhood moments for variance clipping.
    vec3 m1 = vec3( 0.0 ), m2 = vec3( 0.0 );
    vec3 nmin = vec3( 1e9 ), nmax = vec3( -1e9 );
    for ( int y = -1; y <= 1; y++ ) {
      for ( int x = -1; x <= 1; x++ ) {
        vec3 s = tm( texture( tCurrent, vUv + vec2( float( x ), float( y ) ) * uTexel ).rgb * aoMul );
        m1 += s; m2 += s * s;
        nmin = min( nmin, s ); nmax = max( nmax, s );
      }
    }
    vec3 mu = m1 / 9.0;
    vec3 sigma = sqrt( max( m2 / 9.0 - mu * mu, vec3( 0.0 ) ) );
    vec3 lo = max( mu - uClampScale * sigma, nmin );
    vec3 hi = min( mu + uClampScale * sigma, nmax );

    vec3 hist = tm( sampleHistory( prevUv ) );
    vec3 clipped = clamp( hist, lo, hi );
    float rejected = length( hist - clipped );

    vec3 cur = tm( c );
    // Fast movers keep less history; a rejected sample keeps almost none.
    float speed = length( vel / uTexel );
    float blend = uBlend * ( 1.0 - clamp( speed * 0.008, 0.0, 0.55 ) );
    blend *= 1.0 - clamp( rejected * 2.5, 0.0, 0.9 );

    gl_FragColor = vec4( untm( mix( cur, clipped, blend ) ), 1.0 );
  }
`

/**
 * The circle-of-confusion model, shared by the CoC prepass and the composite.
 *
 * FAR-FIELD DEFOCUS IS ALWAYS ON; the thin lens is not. With the aperture shut
 * a grandstand 400 m out resolved as crisply as a wing endplate 6 m away, so
 * aerial haze carried the whole depth cue alone. uFarCoC gives the deep field
 * a little defocus at no cost in the near field, where the CoC stays zero.
 * uNearGuard is the cockpit fix: the halo hoop sits ~0.3 m from the lens.
 */
const COC_GLSL = /* glsl */ `
  uniform float uFocus;       // metres
  uniform float uFocal;       // metres
  uniform float uFStop;
  uniform float uMaxCoC;      // pixels, full-res
  uniform float uThinLens;    // 0 = the aperture is closed (far-field pass only)
  uniform float uFarCoC;      // pixels of defocus the deep distance always gets
  uniform float uFarStart;    // metres
  uniform float uFarEnd;      // metres
  uniform float uNearGuard;   // metres; nothing closer than this ever defocuses

  float coc( float z, float pxPerUnit ) {
    if ( z < uNearGuard ) return 0.0;
    // Signed circle of confusion in pixels; negative = in front of focus.
    float s = uFocus;
    float c = ( uFocal * uFocal * ( z - s ) ) / ( z * uFStop * max( s - uFocal, 1e-4 ) );
    float px = uThinLens * clamp( c / 0.024 * pxPerUnit * 0.5, -uMaxCoC, uMaxCoC );
    float far = uFarCoC * smoothstep( uFarStart, uFarEnd, z );
    // Only ever deepens the FAR side; a near-field (negative) CoC is untouched.
    return ( px >= 0.0 ) ? min( max( px, far ), uMaxCoC ) : px;
  }
`

export const COC_FRAG = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2  uTexel;       // full-res texel
  varying vec2 vUv;
  ${DEPTH_GLSL}
  ${COC_GLSL}

  float coc( float z ) { return coc( z, 1.0 / uTexel.y ); }

  void main() {
    // Downsample 2x2 taking the most extreme CoC, dilating the near field so foreground blur bleeds over the focal plane.
    vec3 col = vec3( 0.0 );
    float near = 0.0, far = 0.0;
    for ( int y = 0; y < 2; y++ ) {
      for ( int x = 0; x < 2; x++ ) {
        vec2 u = vUv + ( vec2( float( x ), float( y ) ) - 0.5 ) * uTexel;
        col += texture( tDiffuse, u ).rgb;
        float c = coc( linearDepth( u ) );
        near = min( near, c );
        far = max( far, c );
      }
    }
    float c = ( abs( near ) > far ) ? near : far;
    gl_FragColor = vec4( col * 0.25, c / uMaxCoC );
  }
`

export const BOKEH_FRAG = /* glsl */ `
  uniform sampler2D tDiffuse;   // half-res colour + coc in alpha
  uniform vec2  uTexel;         // half-res texel
  uniform float uMaxCoC;        // pixels, half-res
  varying vec2 vUv;

  #define TAPS 28

  void main() {
    vec4 centre = texture( tDiffuse, vUv );
    float coc = centre.a;
    float radius = abs( coc ) * uMaxCoC;
    if ( radius < 0.6 ) { gl_FragColor = centre; return; }

    // Tap count follows the radius: the always-on far field asks for ~1.3 px of half-res blur, where 28 golden-angle taps are pure waste.
    int taps = int( clamp( radius * 3.5, 6.0, float( TAPS ) ) );

    vec3 sum = centre.rgb;
    float wsum = 1.0;
    const float GA = 2.39996323;
    for ( int i = 0; i < TAPS; i++ ) {
      if ( i >= taps ) break;
      float t = ( float( i ) + 0.5 ) / float( taps );
      float r = sqrt( t );
      float a = float( i ) * GA;
      vec2 o = vec2( cos( a ), sin( a ) ) * r * radius;
      vec4 s = texture( tDiffuse, vUv + o * uTexel );
      // A sample only contributes if its own CoC reaches this pixel.
      float sr = abs( s.a ) * uMaxCoC;
      float w = clamp( ( sr - length( o ) ) * 0.5 + 1.0, 0.0, 1.0 );
      // Near-field samples always spill forward.
      w = max( w, s.a < -0.02 ? clamp( sr - length( o ) + 1.0, 0.0, 1.0 ) : 0.0 );
      sum += s.rgb * w;
      wsum += w;
    }
    gl_FragColor = vec4( sum / wsum, coc );
  }
`

export const DOF_COMPOSITE_FRAG = /* glsl */ `
  uniform sampler2D tDiffuse;   // full res sharp
  uniform sampler2D tBokeh;     // half res blurred (a = coc)
  uniform vec2  uTexel;
  varying vec2 vUv;
  ${DEPTH_GLSL}
  ${COC_GLSL}

  /**
   * THE BLEND MASK IS THE OWN CoC OF THE PIXEL, NOT THE ONE IT SAMPLED.
   * tBokeh is half res, so a bilinear fetch mixes a defocused background CoC
   * into every pixel within one half-res texel, cross-fading sharp road to the
   * blurred buffer. That is where the pale circular blobs on the tarmac came
   * from. Recomputing the CoC at full res from the depth buffer pins the mask
   * to the geometry. The near field is the exception: an out-of-focus
   * FOREGROUND must spill forward over things that are themselves sharp.
   */
  void main() {
    vec3 sharp = texture( tDiffuse, vUv ).rgb;
    vec4 blur = texture( tBokeh, vUv );
    float own = coc( linearDepth( vUv ), 1.0 / uTexel.y );
    float sampled = blur.a * uMaxCoC;
    float radius = ( sampled < -0.5 ) ? max( abs( sampled ), abs( own ) ) : abs( own );
    float m = smoothstep( 1.0, 3.0, radius );
    gl_FragColor = vec4( mix( sharp, blur.rgb, m ), 1.0 );
  }
`

export const TILE_MAX_FRAG = /* glsl */ `
  uniform sampler2D tVelocity;
  uniform vec2  uTexel;
  uniform vec2  uDir;       // (1,0) or (0,1)
  uniform int   uSteps;
  varying vec2 vUv;
  void main() {
    vec2 best = vec2( 0.0 );
    float bestLen = 0.0;
    for ( int i = 0; i < 64; i++ ) {
      if ( i >= uSteps ) break;
      vec2 u = vUv + ( float( i ) - float( uSteps ) * 0.5 + 0.5 ) * uDir * uTexel;
      vec2 v = texture( tVelocity, u ).xy;
      float l = dot( v, v );
      if ( l > bestLen ) { bestLen = l; best = v; }
    }
    gl_FragColor = vec4( best, 0.0, 1.0 );
  }
`

export const NEIGHBOUR_MAX_FRAG = /* glsl */ `
  uniform sampler2D tTile;
  uniform vec2 uTexel;
  varying vec2 vUv;
  void main() {
    vec2 best = vec2( 0.0 );
    float bestLen = 0.0;
    for ( int y = -1; y <= 1; y++ ) {
      for ( int x = -1; x <= 1; x++ ) {
        vec2 v = texture( tTile, vUv + vec2( float( x ), float( y ) ) * uTexel ).xy;
        float l = dot( v, v );
        if ( l > bestLen ) { bestLen = l; best = v; }
      }
    }
    gl_FragColor = vec4( best, 0.0, 1.0 );
  }
`

export const MOTION_BLUR_FRAG = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform sampler2D tVelocity;
  uniform sampler2D tNeighbour;
  uniform vec2  uResolution;
  uniform vec2  uTexel;
  uniform float uScale;         // shutter (fraction of the frame the shutter is open)
  uniform float uMaxPixelsFrac; // geometry smear ceiling as a FRACTION of frame height
  uniform float uNearFactor;    // ceiling multiplier inside uGradeNear metres
  uniform float uFarFactor;     // ceiling multiplier beyond uGradeFar metres
  uniform float uGradeNear;
  uniform float uGradeFar;
  uniform float uRadialMaxFrac; // vanishing-point smear ceiling, fraction of height
  uniform float uRadialFarFactor; // that ceiling's multiplier in the deep field
  uniform float uRadial;        // extra speed smear at the frame edge
  uniform vec2  uRadialCentre;
  uniform float uJitter;
  uniform float uEgoVel;        // px/frame below which a near pixel is "locked"
  uniform float uEgoNear;       // metres; only this close can a pixel be the subject
  uniform float uDepthGuard;    // silhouette test, as a FRACTION of the centre depth
  uniform float uSpinMaxPx;     // gather ceiling for a near, rotation-dominated pixel
  uniform float uPreserve;      // low-frequency restore, ACROSS the streak only
  varying vec2 vUv;
  ${DEPTH_GLSL}

  #define TAPS 32
  const float SOFT_Z = 0.6;   // metres of depth "thickness" for the comparison

  float coneWeight( float dist, float len ) { return clamp( 1.0 - dist / max( len, 1e-4 ), 0.0, 1.0 ); }
  float cylinderWeight( float dist, float len ) {
    return 1.0 - smoothstep( 0.95 * len, 1.05 * len, dist );
  }
  float softDepth( float za, float zb ) { return clamp( 1.0 - ( za - zb ) / SOFT_Z, 0.0, 1.0 ); }

  /** Interleaved gradient noise (Jimenez). Screen-space, so it dithers per PIXEL. */
  float ign( vec2 p ) {
    return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) );
  }

  /**
   * THE SILHOUETTE GUARD — A LOCAL PLANE FIT IN INVERSE DEPTH.
   * A flat depth tolerance cannot tell the same surface further along from a
   * different object: the tarmac under the front wing changes metres of depth
   * across a 30 px gather while the tyre is centimetres away. Comparing a tap
   * against the surface EXTRAPOLATED from the centre pixel separates them
   * exactly; inverse depth is linear in screen space for any plane, so a
   * grazing ramp fits with zero residual while a wheel on it does not. The
   * smaller of the two one-sided slopes wins, since on a silhouette pixel the
   * other side belongs to the other object.
   * Returns ( 1/z, d(1/z)/dx, d(1/z)/dy ) per pixel.
   */
  vec3 planeFit( vec2 uv, float zC ) {
    float iz = 1.0 / max( zC, 1e-3 );
    float ixp = 1.0 / max( linearDepth( uv + vec2( uTexel.x, 0.0 ) ), 1e-3 ) - iz;
    float ixm = iz - 1.0 / max( linearDepth( uv - vec2( uTexel.x, 0.0 ) ), 1e-3 );
    float iyp = 1.0 / max( linearDepth( uv + vec2( 0.0, uTexel.y ) ), 1e-3 ) - iz;
    float iym = iz - 1.0 / max( linearDepth( uv - vec2( 0.0, uTexel.y ) ), 1e-3 );
    return vec3( iz,
      abs( ixp ) < abs( ixm ) ? ixp : ixm,
      abs( iyp ) < abs( iym ) ? iyp : iym );
  }

  /**
   * THE SMEAR CEILING IS DEPTH-GRADED, AND RELATIVE TO THE FRAME.
   * A global ceiling in absolute pixels cannot be right: large enough that the
   * tarmac under the front wing dissolves and small enough that the horizon
   * stays readable are the same number only if you grade by distance. The near
   * field gets the full fraction of frame height, the far field 18% of it, so
   * the ceiling is also resolution independent.
   */
  float maxPxAt( float z ) {
    float k = mix( uNearFactor, uFarFactor, smoothstep( uGradeNear, uGradeFar, z ) );
    return uMaxPixelsFrac * uResolution.y * k;
  }

  /** Clamp a uv-space velocity to maxPx screen pixels, returning uv. */
  vec2 clampVel( vec2 v, float maxPx ) {
    vec2 px = v * uResolution;
    float l = length( px );
    if ( l > maxPx ) px *= maxPx / l;
    return px / uResolution;
  }

  /**
   * Vanishing-point zoom, clamped against its OWN ceiling. Summing it into the
   * geometry velocity and re-clamping against the geometry ceiling made it
   * mathematically zero across the entire ground plane at racing speed, which
   * is the only place it was wanted. It is a pure screen-space zoom whose
   * magnitude grows with |uv - centre|, so it cannot streak the frame centre.
   */
  vec2 radialAt( vec2 uv, float z ) {
    vec2 toC = uv - uRadialCentre;
    vec2 r = toC * uRadial * smoothstep( 0.05, 0.9, length( toC ) );
    // Optical flow from pure forward translation falls off as 1/z, so the zoom
    // is graded by depth too: ungraded it put 20 px of smear on a cumulus
    // 40 km away.
    float k = mix( 1.0, uRadialFarFactor, smoothstep( uGradeNear, uGradeFar, z ) );
    return clampVel( r, uRadialMaxFrac * uResolution.y * k );
  }

  /**
   * THE EGO SUBJECT: near AND locked to the camera.
   * In an F1 chase cam the car is the sharpest object on screen while the
   * tarmac under it is unreadable; that contrast IS the speed cue. The car
   * sits in 32 px tiles that also hold 226 px/frame of tarmac, so
   * neighbour-max hands every car pixel the tarmac velocity. Measured on
   * chase: bodywork 0.8 px/frame, wing 0.35, kerb 226, near tarmac 176.
   * Derived from the velocity buffer, so it stays inside postfx with no
   * scene-graph contract. It does NOT protect the wheels: the tyre carries
   * 64 px/frame of rotational velocity, so the sidewall smears into a spun
   * ring while the bodywork stays sharp.
   */
  float egoAt( vec2 uv, float z ) {
    float px = length( texture( tVelocity, uv ).xy * uResolution );
    float slow = 1.0 - smoothstep( uEgoVel, uEgoVel * 2.5, px );
    float near = 1.0 - smoothstep( uEgoNear, uEgoNear * 1.8, z );
    return slow * near;
  }

  void main() {
    vec3 centre = texture( tDiffuse, vUv ).rgb;
    float zC = linearDepth( vUv );

    /*
     * THE SUBJECT IS SHARP BY CONSTRUCTION.
     * Below the early-out everything is graded by ego rather than gated on it,
     * because the silhouette needs a soft handover: a hard test leaves a
     * one-texel rim of full-strength smear round the car.
     *
     * Three things smeared a car whose own screen velocity is 0.5 px/frame:
     * the uRadialCentre zoom (2.3 px on the diffuser), the neighbour-max tile
     * (the car shares a 32 px tile with 170 px/frame of tarmac), and the
     * McGuire centre weight 1/max(lenC,1), which fell to 0.44 while 12 near
     * taps scored ~3 each.
     */
    float egoC = egoAt( vUv, zC );
    if ( egoC > 0.995 ) { gl_FragColor = vec4( centre, 1.0 ); return; }
    float maxC = maxPxAt( zC ) * ( 1.0 - 0.96 * egoC );

    vec2 rawC = texture( tVelocity, vUv ).xy * uScale;
    vec2 rawN = texture( tNeighbour, vUv ).xy * uScale;

    /*
     * A SPINNING WHEEL IS NOT A TRANSLATING OBJECT.
     * The spin group is its own node, so uPrevModelMatrix gives the tread a
     * real surface velocity of 60+ px/frame on chase. Correct for the tread,
     * wrong for the outline: a rotation maps a circle onto itself, so the
     * boundary of a spinning wheel is invariant however fast it turns. The
     * gather was being handed the tarmac 226 px/frame and walked straight
     * through the silhouette, which is why the left rear read as a formless
     * ellipse. Rotation-dominated pixels gather along their own axis and are
     * capped at uSpinMaxPx: the tread band spins, the edge stays hard.
     */
    float lenC0 = length( rawC * uResolution );
    float lenN0 = length( rawN * uResolution );
    float nearW = 1.0 - smoothstep( uEgoNear, uEgoNear * 1.8, zC );
    float agree = ( lenC0 * lenN0 > 1e-3 )
      ? abs( dot( rawC * uResolution, rawN * uResolution ) ) / ( lenC0 * lenN0 ) : 1.0;
    float spin = nearW * smoothstep( 3.0, 12.0, lenC0 ) * ( 1.0 - smoothstep( 0.45, 0.92, agree ) );
    maxC = mix( maxC, min( maxC, uSpinMaxPx ), spin );

    vec2 rad = radialAt( vUv, zC ) * ( 1.0 - egoC );
    vec2 vn = clampVel( rawN, maxC ) + rad;
    float lenN = length( vn * uResolution );

    vec2 vc = clampVel( rawC, maxC ) + rad;
    float lenC = length( vc * uResolution );
    if ( lenN < 1.2 && lenC < 1.2 ) { gl_FragColor = vec4( centre, 1.0 ); return; }
    if ( lenC < 0.5 ) { vc = vn * ( 0.5 / max( lenN, 1e-4 ) ); lenC = 0.5; }

    // Tile motion is only trusted where the pixel is not rotating.
    vec2 vAlt = mix( vn, vc, spin );

    // Per-PIXEL dither, not a per-frame constant: an evenly spaced 32-tap gather
    // over a 30 px streak leaves 1 px hard steps, which is exactly the 'parallel
    // ghost lines from an undersampled gather' on the near tarmac. Interleaved
    // gradient noise turns the steps into grain the temporal filter then eats.
    float jitter = ign( gl_FragCoord.xy + vec2( uJitter * 37.0, uJitter * 17.0 ) ) - 0.5;

    vec3 fit = planeFit( vUv, zC );

    vec3 sum = centre * ( 1.0 / max( lenC, 1.0 ) );
    float wsum = 1.0 / max( lenC, 1.0 );

    // TAP COUNT FOLLOWS THE STREAK LENGTH. The ghost banding is a sampling-rate
    // artefact that appears when tap spacing exceeds ~1 px, so pixels per tap
    // is what matters, not taps. A 30 px streak gets the full 32; a 4 px
    // barrier 90 m away gets 8, and spending 32 on it was most of the cost.
    int taps = int( clamp( max( lenN, lenC ) * 1.1, 8.0, float( TAPS ) ) );
    float invT = 1.0 / float( taps + 1 );

    for ( int i = 0; i < TAPS; i++ ) {
      if ( i >= taps ) break;
      float t = mix( -1.0, 1.0, ( float( i ) + jitter + 1.0 ) * invT );
      // Alternate between the tile's dominant motion and this pixel's own.
      vec2 v = ( i % 2 == 0 ) ? vAlt : vc;
      vec2 suv = vUv + v * t * 0.5;
      float zS = linearDepth( suv );
      vec2 vS = clampVel( texture( tVelocity, suv ).xy * uScale, maxPxAt( zS ) ) + radialAt( suv, zS );
      float lenS = length( vS * uResolution );
      float dist = abs( t ) * 0.5 * length( v * uResolution );

      // Where the centre pixel's own surface would be at this tap.
      vec2 oPx = ( suv - vUv ) * uResolution;
      float zPred = 1.0 / max( fit.x + fit.y * oPx.x + fit.z * oPx.y, 1e-5 );
      float rel = ( zS - zPred ) / max( zC, 1.0 );   // +ve: the tap is BEHIND our surface

      // same  : the tap lies on the surface we are standing on
      // ahead : the tap is a genuinely separate object IN FRONT of that surface
      float same  = 1.0 - smoothstep( uDepthGuard, uDepthGuard * 2.4, abs( rel ) );
      float ahead = smoothstep( uDepthGuard * 1.6, uDepthGuard * 4.0, -rel );

      // McGuire 2012 classification. softDepth(a, b) is ~1 when a is CLOSER
      // than b, so the sample-in-front term must be weighted by the SAMPLE
      // velocity and the sample-behind term by OURS. These two were swapped,
      // which is why a chase-locked car and a 30 cm halo hoop came out soft.
      // Both terms are gated by the plane fit: only a genuine occluder may
      // smear ONTO us, and we may only smear ourselves with colour from our
      // OWN surface.
      float behind = softDepth( zC, zS ) * same;
      float w = ahead * coneWeight( dist, lenS )
              + behind * coneWeight( dist, lenC )
              + cylinderWeight( dist, lenS ) * cylinderWeight( dist, lenC ) * 2.0
                * max( same, ahead );

      sum += texture( tDiffuse, suv ).rgb * w;
      wsum += w;
    }
    vec3 blurred = sum / max( wsum, 1e-4 );

    /*
     * MOTION BLUR IS A 1-D INTEGRAL *ALONG* THE VELOCITY.
     * It must not low-pass across it: F1 25 keeps the racing line and the
     * aggregate patches legible THROUGH the smear, because a streak only
     * destroys frequencies parallel to itself. The reconstruction filter leaks
     * across because its taps carry a cone weight in every direction, and the
     * result was a flat purple-grey gradient where the asphalt used to be.
     * Four taps strung along the streak are smooth along it and untouched
     * across it; folding a fifth of that back in returns the low frequencies
     * without returning any along-streak sharpness.
     */
    vec2 dPx = vc * uResolution;
    float dLen = length( dPx );
    vec2 stepUv = ( dLen > 1e-4 ? dPx / dLen : vec2( 1.0, 0.0 ) ) * uTexel;
    vec3 lowF = ( texture( tDiffuse, vUv + stepUv * 1.5 ).rgb
                + texture( tDiffuse, vUv - stepUv * 1.5 ).rgb
                + texture( tDiffuse, vUv + stepUv * 4.0 ).rgb
                + texture( tDiffuse, vUv - stepUv * 4.0 ).rgb ) * 0.25;
    // A rotating surface gets MORE of it back: the tread bands and the sidewall
    // arc run across the circumferential streak, and they are the whole read.
    float keep = mix( uPreserve, min( uPreserve * 2.1, 0.5 ), spin )
      * ( 1.0 - egoC ) * smoothstep( 2.0, 9.0, lenC );

    gl_FragColor = vec4( mix( blurred, lowF, keep ), 1.0 );
  }
`

export const BLOOM_PREFILTER_FRAG = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2  uTexel;
  uniform float uExposure;    // THE single exposure, same value the composite uses
  uniform float uThreshold;   // EXPOSED units: 1.0 == diffuse white
  uniform float uKnee;
  uniform float uClamp;       // firefly ceiling, EXPOSED units
  varying vec2 vUv;
  ${LUMA_GLSL}

  // Everything the bloom sees is already exposed, so the threshold and the
  // firefly clamp are relative to the tone map white point. The clamp is a
  // soft (Reinhard) knee: a hard cut makes the sun disc a flat plateau.
  vec3 fetch( vec2 uv ) {
    vec3 c = max( texture( tDiffuse, uv ).rgb, vec3( 0.0 ) ) * uExposure;
    float m = max( c.r, max( c.g, c.b ) );
    // m -> m / (1 + m/clamp): identity for small m, asymptotic to uClamp.
    float soft = m / ( 1.0 + m / uClamp );
    return c * ( soft / max( m, 1e-5 ) );
  }

  void main() {
  // Karis average over a 2x2 box: weights each sample by 1/(1+luma) so one firefly cannot dominate the mip chain.
    vec3 s0 = fetch( vUv + vec2( -uTexel.x, -uTexel.y ) );
    vec3 s1 = fetch( vUv + vec2(  uTexel.x, -uTexel.y ) );
    vec3 s2 = fetch( vUv + vec2( -uTexel.x,  uTexel.y ) );
    vec3 s3 = fetch( vUv + vec2(  uTexel.x,  uTexel.y ) );
    float w0 = 1.0 / ( 1.0 + luma( s0 ) );
    float w1 = 1.0 / ( 1.0 + luma( s1 ) );
    float w2 = 1.0 / ( 1.0 + luma( s2 ) );
    float w3 = 1.0 / ( 1.0 + luma( s3 ) );
    vec3 c = ( s0 * w0 + s1 * w1 + s2 * w2 + s3 * w3 ) / ( w0 + w1 + w2 + w3 );

  // Soft-knee threshold (Jimenez): a smooth quadratic shoulder instead of a hard cut.
    float br = max( c.r, max( c.g, c.b ) );
    float soft = clamp( br - uThreshold + uKnee, 0.0, 2.0 * uKnee );
    soft = soft * soft / ( 4.0 * uKnee + 1e-4 );
    float contribution = max( soft, br - uThreshold ) / max( br, 1e-4 );
    gl_FragColor = vec4( c * contribution, 1.0 );
  }
`

export const BLOOM_DOWN_FRAG = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 uTexel;
  varying vec2 vUv;
  void main() {
    // 13-tap "dual filter" downsample: no aliasing crawl, no box artefacts.
    vec3 a = texture( tDiffuse, vUv + uTexel * vec2( -2.0,  2.0 ) ).rgb;
    vec3 b = texture( tDiffuse, vUv + uTexel * vec2(  0.0,  2.0 ) ).rgb;
    vec3 c = texture( tDiffuse, vUv + uTexel * vec2(  2.0,  2.0 ) ).rgb;
    vec3 d = texture( tDiffuse, vUv + uTexel * vec2( -2.0,  0.0 ) ).rgb;
    vec3 e = texture( tDiffuse, vUv ).rgb;
    vec3 f = texture( tDiffuse, vUv + uTexel * vec2(  2.0,  0.0 ) ).rgb;
    vec3 g = texture( tDiffuse, vUv + uTexel * vec2( -2.0, -2.0 ) ).rgb;
    vec3 h = texture( tDiffuse, vUv + uTexel * vec2(  0.0, -2.0 ) ).rgb;
    vec3 i = texture( tDiffuse, vUv + uTexel * vec2(  2.0, -2.0 ) ).rgb;
    vec3 j = texture( tDiffuse, vUv + uTexel * vec2( -1.0,  1.0 ) ).rgb;
    vec3 k = texture( tDiffuse, vUv + uTexel * vec2(  1.0,  1.0 ) ).rgb;
    vec3 l = texture( tDiffuse, vUv + uTexel * vec2( -1.0, -1.0 ) ).rgb;
    vec3 m = texture( tDiffuse, vUv + uTexel * vec2(  1.0, -1.0 ) ).rgb;
    vec3 o = ( j + k + l + m ) * 0.125;
    o += ( a + b + d + e ) * 0.03125;
    o += ( b + c + e + f ) * 0.03125;
    o += ( d + e + g + h ) * 0.03125;
    o += ( e + f + h + i ) * 0.03125;
    gl_FragColor = vec4( o, 1.0 );
  }
`

export const BLOOM_UP_FRAG = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2  uTexel;
  uniform float uRadius;
  uniform float uScatter;    // per-level energy weight; see the note in render()
  varying vec2 vUv;
  void main() {
    vec2 r = uTexel * uRadius;
    vec3 s = texture( tDiffuse, vUv + vec2( -r.x,  r.y ) ).rgb;
    s += texture( tDiffuse, vUv + vec2( 0.0,  r.y ) ).rgb * 2.0;
    s += texture( tDiffuse, vUv + vec2(  r.x,  r.y ) ).rgb;
    s += texture( tDiffuse, vUv + vec2( -r.x, 0.0 ) ).rgb * 2.0;
    s += texture( tDiffuse, vUv ).rgb * 4.0;
    s += texture( tDiffuse, vUv + vec2(  r.x, 0.0 ) ).rgb * 2.0;
    s += texture( tDiffuse, vUv + vec2( -r.x, -r.y ) ).rgb;
    s += texture( tDiffuse, vUv + vec2( 0.0, -r.y ) ).rgb * 2.0;
    s += texture( tDiffuse, vUv + vec2(  r.x, -r.y ) ).rgb;
    gl_FragColor = vec4( s * 0.0625 * uScatter, 1.0 );
  }
`

export const COMPOSITE_FRAG = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform sampler2D tBloom;
  uniform sampler2D tDirt;
  uniform sampler3D uLut;

  uniform float uExposure;
  uniform float uBloom;
  uniform float uDirt;
  uniform float uAberration;
  uniform float uDistortion;
  uniform vec3  uSunScreen;      // xy = uv, z = visibility
  uniform float uFlare;
  uniform float uAspect;
  uniform float uLutSize;
  uniform float uLutMix;
  uniform float uSaturation;
  uniform vec3  uSlope;
  uniform vec3  uOffset;
  uniform vec3  uPower;
  uniform float uHighlightRolloff;
  varying vec2 vUv;
  ${DEPTH_GLSL}
  ${ACES_GLSL}
  ${LUMA_GLSL}

  /** Barrel + per-channel lateral chromatic aberration in one UV warp. */
  vec2 warp( vec2 uv, float k ) {
    vec2 c = uv - 0.5;
    float r2 = dot( c, c );
    return 0.5 + c * ( 1.0 + k * r2 );
  }

  vec3 sampleScene( vec2 uv ) {
    if ( uAberration < 1e-6 && uDistortion < 1e-6 ) return texture( tDiffuse, uv ).rgb;
    float d = uDistortion;
    float a = uAberration;
    vec3 c;
    c.r = texture( tDiffuse, warp( uv, d - a ) ).r;
    c.g = texture( tDiffuse, warp( uv, d ) ).g;
    c.b = texture( tDiffuse, warp( uv, d + a ) ).b;
    return c;
  }

  vec3 lensFlare( vec2 uv, float vis ) {
    vec2 sp = uSunScreen.xy;
    vec2 d = ( uv - sp ) * vec2( uAspect, 1.0 );
    float dist = length( d );

    // Anamorphic streak + two-lobe halo.
    float streak = exp( -abs( d.x ) * 7.0 ) * exp( -abs( d.y ) * 300.0 );
    float glow = exp( -dist * 14.0 ) * 0.22 + exp( -dist * 46.0 ) * 0.55;
    vec3 flare = vec3( 1.0, 0.84, 0.60 ) * glow;
    flare += vec3( 0.45, 0.68, 1.0 ) * streak * 0.55;

    // Ghosts marching along the sun -> centre axis, alternating warm/cool.
    vec2 axis = vec2( 0.5 ) - sp;
    for ( int i = 0; i < 5; i++ ) {
      float k = float( i );
      vec2 g = sp + axis * ( 0.42 + k * 0.36 );
      float gd = length( ( uv - g ) * vec2( uAspect, 1.0 ) );
      float s = 0.030 + k * 0.022;
      float ring = smoothstep( s, s * 0.55, gd ) * ( 1.0 - smoothstep( s * 0.45, 0.0, gd ) * 0.75 );
      vec3 tint = ( mod( k, 2.0 ) < 1.0 ) ? vec3( 0.95, 0.52, 0.30 ) : vec3( 0.30, 0.62, 1.0 );
      flare += tint * ring * 0.085;
    }
    return flare * vis;
  }

  void main() {
    // THE exposure, applied exactly once, to scene-referred linear radiance.
    // The bloom chain had the identical scalar applied in its own prefilter,
    // so it is added here in the same exposed space and is NOT multiplied again.
    vec3 col = sampleScene( vUv ) * uExposure;

    vec3 bloom = texture( tBloom, warp( vUv, uDistortion ) ).rgb;
    vec3 dirt = texture( tDirt, vUv ).rgb;
    col += bloom * uBloom * ( 1.0 + dirt * uDirt * 6.0 );

    // Sun flare, occluded by anything the depth buffer says is in the way.
    if ( uFlare > 0.0 && uSunScreen.z > 0.0 ) {
      float open = 0.0;
      for ( int i = 0; i < 5; i++ ) {
        float a = float( i ) * 1.2566;
        vec2 o = vec2( cos( a ), sin( a ) ) * 0.012;
        vec2 u = clamp( uSunScreen.xy + vec2( o.x / uAspect, o.y ), vec2( 0.001 ), vec2( 0.999 ) );
        open += step( 0.9999, rawDepth( u ) );
      }
      open /= 5.0;
      float vis = uSunScreen.z * open;
      col += lensFlare( vUv, vis ) * uFlare * ( 1.0 + dirt.r * uDirt * 3.0 );
    }

    // --- scene-referred grade (ASC CDL) ------------------------------------
    col = pow( max( col * uSlope + uOffset, vec3( 0.0 ) ), uPower );
    // Gentle highlight desaturation before the tone map keeps sunlit carbon and white paint from clipping flat.
    float l = luma( col );
    col = mix( col, vec3( l ), clamp( ( l - 1.0 ) * uHighlightRolloff, 0.0, 0.6 ) );

    // THE tone map. Exactly one, here, on exposed scene-referred linear values.
    // renderer.toneMapping is NoToneMapping precisely so this is the only one.
    col = acesFitted( col );

    // --- display-referred grade -------------------------------------------
    col = clamp( col, 0.0, 1.0 );
    // sRGB transfer, then the LUT operates on display values.
    vec3 srgb = mix( col * 12.92, 1.055 * pow( col, vec3( 1.0 / 2.4 ) ) - 0.055, step( 0.0031308, col ) );

    float px = 1.0 / uLutSize;
    vec3 uvw = vec3( 0.5 * px ) + clamp( srgb, 0.0, 1.0 ) * ( 1.0 - px );
    vec3 graded = texture( uLut, uvw ).rgb;
    srgb = mix( srgb, graded, uLutMix );

    float gLum = luma( srgb );
    srgb = mix( vec3( gLum ), srgb, uSaturation );

    gl_FragColor = vec4( max( srgb, vec3( 0.0 ) ), 1.0 );
  }
`

export const FINISH_FRAG = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2  uTexel;
  uniform float uSharpen;
  uniform float uVignette;
  uniform float uGrain;
  uniform float uGrainScale;
  uniform float uTime;
  uniform float uAspect;
  varying vec2 vUv;
  ${LUMA_GLSL}

  float hash( vec2 p ) {
    p = fract( p * vec2( 443.897, 441.423 ) );
    p += dot( p, p.yx + 19.19 );
    return fract( ( p.x + p.y ) * p.x );
  }

  void main() {
    vec3 e = texture( tDiffuse, vUv ).rgb;
    vec3 col = e;

    if ( uSharpen > 0.001 ) {
      // AMD CAS: contrast-adaptive, so flat sky stays clean and edges crisp.
      vec3 n = texture( tDiffuse, vUv + vec2( 0.0, -uTexel.y ) ).rgb;
      vec3 s = texture( tDiffuse, vUv + vec2( 0.0,  uTexel.y ) ).rgb;
      vec3 w = texture( tDiffuse, vUv + vec2( -uTexel.x, 0.0 ) ).rgb;
      vec3 ea = texture( tDiffuse, vUv + vec2(  uTexel.x, 0.0 ) ).rgb;
      vec3 mn = min( min( min( n, s ), min( w, ea ) ), e );
      vec3 mx = max( max( max( n, s ), max( w, ea ) ), e );
      vec3 amp = sqrt( clamp( min( mn, 1.0 - mx ) / max( mx, vec3( 1e-4 ) ), 0.0, 1.0 ) );
      vec3 wgt = -amp * ( uSharpen * 0.2 );
      col = clamp( ( e + ( n + s + w + ea ) * wgt ) / ( 1.0 + 4.0 * wgt ), 0.0, 1.0 );
    }

    // Vignette: cos^4 falloff, aspect-correct so it is not an oval on 16:9.
    vec2 vc = ( vUv - 0.5 ) * vec2( uAspect / 1.7778, 1.0 );
    float r2 = dot( vc, vc );
    col *= clamp( 1.0 - uVignette * r2 * 2.2 - uVignette * r2 * r2 * 1.6, 0.0, 1.0 );

    // Grain: scaled by exposure (a lifted image is a noisier image) and pushed
    // into the shadows where real film grain lives.
    float l = luma( col );
    float g = hash( vUv * 1131.0 + fract( uTime * 3.7 ) * 271.0 ) - 0.5;
    float g2 = hash( vUv.yx * 733.0 + fract( uTime * 2.1 ) * 97.0 ) - 0.5;
    col += ( g * 0.75 + g2 * 0.25 ) * uGrain * uGrainScale * ( 0.30 + 0.70 * ( 1.0 - l ) );

    // Ordered dither kills 8-bit banding in the sky gradient.
    float d = hash( floor( vUv / uTexel ) * 0.017 ) - 0.5;
    col += d / 255.0;

    gl_FragColor = vec4( max( col, vec3( 0.0 ) ), 1.0 );
  }
`

/**
 * Builds the default race day look LUT: cool shadows, warm highlights, gentle
 * contrast S-curve, extra saturation. Operates on DISPLAY-referred sRGB.
 */

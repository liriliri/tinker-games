import * as THREE from 'three'
import { cloudFieldGLSL, createCloudField } from './cloudField'

// -- Atmosphere constants (shared by the GLSL and JS implementations) --
const R_GROUND = 6360e3
const R_TOP = 6420e3
const BETA_R = [5.802e-6, 13.558e-6, 33.1e-6] // Rayleigh scattering, per metre
// Mie scattering / extinction — same mild Angstrom slope as the GLSL.
const BETA_M_S = [3.996e-6 * 0.93, 3.996e-6, 3.996e-6 * 1.09]
const BETA_M_E = [4.44e-6 * 0.93, 4.44e-6, 4.44e-6 * 1.09]
const BETA_O = [0.65e-6, 1.881e-6, 0.085e-6]
const H_RAYLEIGH = 8000
const H_MIE = 1200

// -- GLSL --

const ATMOSPHERE_GLSL = /* glsl */ `
const float PI = 3.141592653589793;
const float R_GROUND = 6360000.0;
const float R_TOP    = 6420000.0;
const vec3  BETA_R   = vec3( 5.802e-6, 13.558e-6, 33.1e-6 );
// Aerosol extinction is stronger in blue, warming the horizon along long sightlines.
const vec3  BETA_M_S = 3.996e-6 * vec3( 0.93, 1.00, 1.09 );
const vec3  BETA_M_E = 4.44e-6  * vec3( 0.93, 1.00, 1.09 );
const vec3  BETA_O   = vec3( 0.650e-6, 1.881e-6, 0.085e-6 );
const float H_RAYLEIGH = 8000.0;
const float H_MIE      = 1200.0;

// Ozone peaks at 25 km, shaping the blue of twilight.
vec3 speciesDensity( float h ) {
  return vec3(
    exp( -h / H_RAYLEIGH ),
    exp( -h / H_MIE ) * uTurbidity * ( 1.0 / 2.4 ),
    max( 0.0, 1.0 - abs( h - 25000.0 ) / 15000.0 )
  );
}

vec3 extinction( vec3 od ) {
  return exp( -( BETA_R * od.x + BETA_M_E * od.y + BETA_O * od.z ) );
}

float raySphereFar( vec3 o, vec3 d, float r ) {
  float b = dot( o, d );
  float c = dot( o, o ) - r * r;
  float disc = b * b - c;
  if ( disc < 0.0 ) return -1.0;
  return -b + sqrt( disc );
}

float raySphereNear( vec3 o, vec3 d, float r ) {
  float b = dot( o, d );
  float c = dot( o, o ) - r * r;
  float disc = b * b - c;
  if ( disc < 0.0 ) return -1.0;
  float t = -b - sqrt( disc );
  return t;
}

float rayleighPhase( float mu ) { return ( 3.0 / ( 16.0 * PI ) ) * ( 1.0 + mu * mu ); }

float hgPhase( float mu, float g ) {
  float g2 = g * g;
  return ( 1.0 / ( 4.0 * PI ) ) * ( 1.0 - g2 ) / pow( max( 1.0 + g2 - 2.0 * g * mu, 1e-4 ), 1.5 );
}

vec3 sunTransmittance( vec3 p, vec3 dir ) {
  if ( raySphereNear( p, dir, R_GROUND ) > 0.0 ) return vec3( 0.0 );
  float t = raySphereFar( p, dir, R_TOP );
  if ( t <= 0.0 ) return vec3( 1.0 );
  float ds = t / float( ATMO_LIGHT_STEPS );
  vec3 od = vec3( 0.0 );
  for ( int i = 0; i < ATMO_LIGHT_STEPS; i ++ ) {
    vec3 q = p + dir * ( ( float( i ) + 0.5 ) * ds );
    od += speciesDensity( length( q ) - R_GROUND ) * ds;
  }
  return extinction( od );
}

vec3 atmosphereRadiance( vec3 ro, vec3 rd, vec3 sun, float tMaxLimit, out vec3 outTransmittance ) {
  float tMax = raySphereFar( ro, rd, R_TOP );
  float tGround = raySphereNear( ro, rd, R_GROUND );
  bool hitGround = tGround > 0.0;
  if ( hitGround ) tMax = min( tMax, tGround );
  tMax = min( tMax, tMaxLimit );

  float mu = dot( rd, sun );
  float pr = rayleighPhase( mu );
  float pm = hgPhase( mu, uMieG );

  vec3 sumR = vec3( 0.0 );
  vec3 sumM = vec3( 0.0 );
  vec3 od = vec3( 0.0 );
  vec3 tr = vec3( 1.0 );

  // Quadratic spacing concentrates samples in the dense lower atmosphere.
  float prev = 0.0;
  for ( int i = 0; i < ATMO_STEPS; i ++ ) {
    float f1 = float( i + 1 ) / float( ATMO_STEPS );
    float t1 = tMax * f1 * f1;
    float seg = t1 - prev;
    vec3 p = ro + rd * ( prev + seg * 0.5 );
    prev = t1;

    vec3 d = speciesDensity( length( p ) - R_GROUND ) * seg;
    od += d;
    tr = extinction( od );
    vec3 ts = sunTransmittance( p, sun );
    sumR += d.x * tr * ts;
    sumM += d.y * tr * ts;
  }

  outTransmittance = tr;

  vec3 single = ( sumR * BETA_R * pr + sumM * BETA_M_S * pm );
  // Approximate repeated scattering to keep shadows from becoming too dark and saturated.
  vec3 multi = ( sumR * BETA_R + sumM * BETA_M_S * 0.5 ) * ( uMultiScatter / ( 4.0 * PI ) );

  // Achromatic aerosol scattering adds a pale horizon without bleaching the zenith.
  multi += sumM * ( BETA_M_S.g * uHazeMulti / ( 4.0 * PI ) );

  vec3 L = ( single + multi ) * uSunIrradiance;

  if ( hitGround ) {
    // Ground bounce lights the lower hemisphere of the environment map.
    vec3 g = ro + rd * tMax;
    vec3 n = normalize( g );
    vec3 gs = sunTransmittance( g, sun );
    L += tr * uGroundColour * uSunIrradiance * ( max( 0.0, dot( n, sun ) ) * gs + vec3( 0.05 ) ) / PI;
  }
  return L;
}
`

const NOISE_GLSL = /* glsl */ `
float hash13( vec3 p ) {
  p = fract( p * 0.1031 );
  p += dot( p, p.zyx + 31.32 );
  return fract( ( p.x + p.y ) * p.z );
}

float vnoise3( vec3 x ) {
  vec3 i = floor( x );
  vec3 f = fract( x );
  f = f * f * ( 3.0 - 2.0 * f );
  float n000 = hash13( i );
  float n100 = hash13( i + vec3( 1.0, 0.0, 0.0 ) );
  float n010 = hash13( i + vec3( 0.0, 1.0, 0.0 ) );
  float n110 = hash13( i + vec3( 1.0, 1.0, 0.0 ) );
  float n001 = hash13( i + vec3( 0.0, 0.0, 1.0 ) );
  float n101 = hash13( i + vec3( 1.0, 0.0, 1.0 ) );
  float n011 = hash13( i + vec3( 0.0, 1.0, 1.0 ) );
  float n111 = hash13( i + vec3( 1.0, 1.0, 1.0 ) );
  return mix(
    mix( mix( n000, n100, f.x ), mix( n010, n110, f.x ), f.y ),
    mix( mix( n001, n101, f.x ), mix( n011, n111, f.x ), f.y ),
    f.z );
}

float fbm3_2( vec3 p ) {
  float s = vnoise3( p ) * 0.5;
  p = p * 2.17 + vec3( 11.3, 7.7, 5.1 );
  s += vnoise3( p ) * 0.25;
  return s / 0.75;
}

float fbm3_3( vec3 p ) {
  float s = vnoise3( p ) * 0.5;
  p = p * 2.17 + vec3( 11.3, 7.7, 5.1 );
  s += vnoise3( p ) * 0.25;
  p = p * 2.17 + vec3( 11.3, 7.7, 5.1 );
  s += vnoise3( p ) * 0.125;
  return s / 0.875;
}

// Interleaved gradient noise (Jimenez) offsets the ray march with little visible mottling.
float ign( vec2 pix, float frame ) {
  pix += 5.588238 * frame;
  return fract( 52.9829189 * fract( dot( pix, vec2( 0.06711056, 0.00583715 ) ) ) );
}
`

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * vec4( mat3( modelViewMatrix ) * position, 1.0 );
  gl_Position = p.xyww;
}
`

export const atmosphericSkyFragment = /* glsl */ `
precision highp float;

varying vec3 vDir;

uniform vec3  uSunDir;
uniform float uSunIrradiance;
uniform float uMultiScatter;
uniform float uHazeMulti;
uniform float uMieG;
uniform float uTurbidity;
uniform vec3  uGroundColour;
uniform float uIntensity;
uniform float uMaxRadiance;
uniform float uViewAltitude;

uniform float uSunAngularRadius;
uniform float uSunDiscIntensity;

uniform float uCloudCoverage;
uniform float uCloudDensity;
uniform float uCloudBase;
uniform float uCloudThickness;
uniform float uCloudScale;
uniform vec3  uCloudOffset;
uniform float uCloudAbsorption;
uniform float uCloudGain;
uniform float uCloudAmbient;
uniform float uCloudContrast;
uniform float uCloudErosion;
uniform vec3  uSkyZenith;
uniform vec3  uSkyHorizon;

uniform float uCirrusHeight;
uniform float uCirrusAmount;
uniform float uCirrusOpacity;
uniform float uCirrusGain;

uniform float uDitherFrame;

uniform float uNight;
uniform vec3  uMoonDir;
uniform float uMoonIntensity;

${ATMOSPHERE_GLSL}
${NOISE_GLSL}

${cloudFieldGLSL}

// Low clouds

float remap01( float x, float lo, float hi ) {
  return clamp( ( x - lo ) / max( hi - lo, 1e-4 ), 0.0, 1.0 );
}

float cloudShape( vec3 p ) {
  float h = ( length( p ) - R_GROUND - uCloudBase ) / uCloudThickness;
  return cloudLayerBody( ( p + uCloudOffset ) * uCloudScale, h, uCloudCoverage );
}

float cloudDetail( vec3 p, float density ) {
  vec3 q = ( p + uCloudOffset ) * uCloudScale;
  float far = smoothstep( 22000.0, 95000.0, length( p.xz ) );
  // Fade erosion once the march can no longer resolve fine detail.
  float strength = uCloudErosion * ( 0.14 + 0.32 * ( 1.0 - density ) ) * ( 1.0 - far * 0.78 );
  return erodeCloudBody( q / 5400.0 + vec3( 0.12, 0.31, 0.43 ), density, strength )
       * uCloudDensity;
}

// A cone of shadow samples lets nearby billows occlude the sun.
float cloudLightDepth( vec3 p, vec3 sun, vec3 ta, vec3 tb, float jitter ) {
  float ds = uCloudThickness * 0.062;
  // Jitter the shadow samples to avoid visible shells.
  float t = ds * ( 0.18 + 0.82 * jitter );
  float acc = 0.0;
  for ( int i = 0; i < CLOUD_LIGHT_STEPS; i ++ ) {
    float a = float( i ) * 2.39996 + jitter * 6.2831853;
    vec3 off = ( ta * cos( a ) + tb * sin( a ) ) * t * 0.33;
    acc += cloudShape( p + sun * t + off ) * uCloudDensity * ds;
    t += ds;
    ds *= 1.45;
  }
  acc += cloudShape( p + sun * ( t + uCloudThickness * 0.9 ) )
       * uCloudDensity * uCloudThickness * 0.85;
  return acc;
}

// Returns premultiplied radiance and reports transmission and the first cloud hit.
vec3 marchClouds( vec3 ro, vec3 rd, vec3 sun, float dither,
                  out float transmittance, out float firstHit ) {
  transmittance = 1.0;
  firstHit = 1e9;
  if ( uCloudDensity <= 0.001 || uCloudCoverage <= 0.001 ) return vec3( 0.0 );
  if ( raySphereNear( ro, rd, R_GROUND ) > 0.0 ) return vec3( 0.0 );

  float rBase = R_GROUND + uCloudBase;
  float rTop = R_GROUND + uCloudBase + uCloudThickness;
  float tNear = raySphereFar( ro, rd, rBase );
  float tFar = raySphereFar( ro, rd, rTop );
  if ( tFar <= 0.0 ) return vec3( 0.0 );
  tNear = max( tNear, 0.0 );
  if ( tFar <= tNear ) return vec3( 0.0 );

  float span = min( tFar - tNear, CLOUD_RANGE );
  float tEnd = tNear + span;

  float dsUnit = uCloudThickness * CLOUD_DS_FRAC;

  // Longer empty strides at grazing angles keep the horizon within the sample budget.
  float skipScale = min( 1.0 / max( abs( rd.y ), 0.06 ), CLOUD_SKIP_MAX );

  float mu = dot( rd, sun );
  vec3 sunT = sunTransmittance( ro + vec3( 0.0, uCloudBase, 0.0 ), sun );
  vec3 sunCol = sunT * uSunIrradiance * uCloudGain;

  vec3 ta = normalize( abs( sun.y ) < 0.9 ? cross( sun, vec3( 0.0, 1.0, 0.0 ) ) : vec3( 1.0, 0.0, 0.0 ) );
  vec3 tb = cross( sun, ta );

  float ceilL = max( dot( uSkyHorizon, vec3( 0.2126, 0.7152, 0.0722 ) ),
                     dot( uSkyZenith,  vec3( 0.2126, 0.7152, 0.0722 ) ) ) * uCloudContrast;

  vec3 acc = vec3( 0.0 );
  // Jitter across the full skip stride to hide quantisation at the first cloud boundary.
  float t = tNear + dsUnit * skipScale * dither;
  float ld = 0.0;
  bool refine = false;
  for ( int i = 0; i < CLOUD_STEPS; i ++ ) {
    if ( transmittance < 0.008 || t >= tEnd ) break;
    float ds = dsUnit * ( 1.0 + t * CLOUD_LOD_RATE );
    vec3 p = ro + rd * t;

    float dBase = cloudShape( p );

    float dsSkip = ds * skipScale;

    if ( dBase <= 0.0015 ) {
      t += dsSkip * 2.2;
      refine = true;
      continue;
    }
    if ( refine ) {
      // Rewind by less than the skip stride to refine the edge without repeating the same samples.
      refine = false;
      t = max( tNear, t - dsSkip * 1.3 );
      continue;
    }

    float d = cloudDetail( p, dBase );
    if ( d > 0.0015 ) {
      if ( firstHit > 1e8 ) firstHit = t;
      float alt = clamp( ( length( p ) - R_GROUND - uCloudBase ) / uCloudThickness, 0.0, 1.0 );
      if ( transmittance > 0.16 ) ld = cloudLightDepth( p, sun, ta, tb, dither );
      float tau = ld * uCloudAbsorption;

      // Successively dimmer, broader scattering orders soften cloud interiors (Wrenninge).
      float a = 1.0, b = 1.0, c = 1.0;
      vec3 direct = vec3( 0.0 );
      for ( int o = 0; o < 3; o ++ ) {
        float ph = mix( hgPhase( mu, 0.48 * c ), hgPhase( mu, -0.24 * c ), 0.30 ) * 4.0 * PI;
        direct += sunCol * ( b * exp( -tau * a ) * ph );
        a *= 0.44; b *= 0.56; c *= 0.58;
      }

      float powder = 1.0 - exp( -tau * 3.4 );
      direct *= mix( 1.0, 0.30 + 0.70 * powder, 0.60 * clamp( -mu, 0.0, 1.0 ) );

      float skyView = ( 0.30 + 0.70 * alt * alt ) * exp( -tau * 0.10 );
      vec3 ambCol = mix( uSkyHorizon, uSkyZenith, 0.30 + 0.55 * alt );
      ambCol = mix( vec3( dot( ambCol, vec3( 0.2126, 0.7152, 0.0722 ) ) ), ambCol, 0.42 + 0.58 * alt );
      vec3 ambient = ambCol * skyView * uCloudAmbient
                   + uGroundColour * uSunIrradiance * 0.038 * ( 1.0 - alt ) * ( 0.4 + 0.6 * max( sun.y, 0.0 ) );

      vec3 S = direct + ambient;
      // Apply the knee to luminance so bright clouds keep their hue.
      float sl = max( dot( S, vec3( 0.2126, 0.7152, 0.0722 ) ), 1e-5 );
      S *= 1.0 / pow( 1.0 + pow( sl / ceilL, 3.0 ), 0.33333 );

      float stepT = exp( -d * uCloudAbsorption * ds );
      acc += transmittance * S * ( 1.0 - stepT );
      transmittance *= stepT;
    }
    t += ds;
  }
  return acc;
}

// High cirrus

float cirrusDensity( vec3 p, float amount, float wind, float freq, float seed ) {
  vec3 q = p + uCloudOffset * wind;
  // Warp the wind-aligned coordinates to break up straight cirrus bands.
  float curl = vnoise3( q * 0.000035 + seed ) - 0.5;
  vec3 s = vec3( q.x * 0.000022, 0.0, q.z * 0.000094 + curl * 0.45 ) * freq;
  float cov = clamp( amount * ( 0.10 + 1.55 * vnoise3( s * 0.55 + 41.0 + seed ) ), 0.0, 0.95 );
  float band = fbm3_3( s * 3.4 + vec3( 3.1, 8.4, 1.7 ) + seed );
  float d = remap01( band, 1.0 - cov, 1.0 - cov * 0.34 );
  if ( d <= 0.0 ) return 0.0;
  float fine = fbm3_2( vec3( s.x * 7.0, 0.0, s.z * 24.0 ) + vec3( 0.0, 21.0, 0.0 ) + seed );
  return remap01( d, 0.44 * fine * ( 1.0 - d ), 1.0 );
}

vec3 shadeCirrus( vec3 ro, vec3 rd, vec3 sun, vec3 skyL, float ceilL,
                  float height, float amount, float opacity, float wind, float freq, float seed,
                  inout float transmittance ) {
  if ( amount <= 0.001 ) return vec3( 0.0 );
  if ( raySphereNear( ro, rd, R_GROUND ) > 0.0 ) return vec3( 0.0 );
  float t = raySphereFar( ro, rd, R_GROUND + height );
  if ( t <= 0.0 ) return vec3( 0.0 );

  vec3 p = ro + rd * t;
  float d = cirrusDensity( p, amount, wind, freq, seed );
  if ( d <= 0.002 ) return vec3( 0.0 );

  // Cap grazing optical depth so the veil does not close off the horizon.
  float slant = 1.0 / max( abs( rd.y ), 0.055 );
  float od = d * opacity * min( slant, 7.0 );
  float alpha = 1.0 - exp( -od );

  float mu = dot( rd, sun );
  // Forward scattering brightens the cirrus when backlit.
  float ph = mix( hgPhase( mu, 0.82 ), hgPhase( mu, 0.10 ), 0.42 ) * 4.0 * PI;
  vec3 sunT = sunTransmittance( ro + vec3( 0.0, height, 0.0 ), sun );
  vec3 S = sunT * uSunIrradiance * uCirrusGain * ph * exp( -od * 0.8 ) + skyL * 0.80;

  float sl = max( dot( S, vec3( 0.2126, 0.7152, 0.0722 ) ), 1e-5 );
  S *= 1.0 / pow( 1.0 + pow( sl / ceilL, 3.0 ), 0.33333 );

  float fade = smoothstep( 55000.0, 210000.0, t );
  S = mix( S, uSkyHorizon, fade );
  alpha *= 1.0 - 0.35 * fade;

  transmittance *= 1.0 - alpha;
  return S * alpha;
}


vec3 starField( vec3 dir ) {
  vec3 acc = vec3( 0.0 );
  vec3 g = dir * 260.0;
  vec3 c = floor( g );
  // Check neighboring cells so stars do not clip at cell borders.
  for ( int x = 0; x <= 1; x ++ )
  for ( int y = 0; y <= 1; y ++ )
  for ( int z = 0; z <= 1; z ++ ) {
    vec3 cell = c + vec3( float( x ), float( y ), float( z ) );
    float h = hash13( cell );
    if ( h < 0.985 ) continue;
    vec3 jitter = vec3( hash13( cell + 3.1 ), hash13( cell + 7.7 ), hash13( cell + 13.3 ) ) - 0.5;
    float d = length( g - ( cell + 0.5 + jitter * 0.8 ) );
    float mag = pow( hash13( cell + 21.7 ), 3.0 );
    vec3 tint = mix( vec3( 0.72, 0.82, 1.0 ), vec3( 1.0, 0.86, 0.68 ), hash13( cell + 41.3 ) );
    acc += tint * mag * exp( -d * d * 16.0 );
  }
  return acc * 2.2;
}

void main() {
  vec3 dir = normalize( vDir );
  vec3 sun = normalize( uSunDir );
  vec3 ro = vec3( 0.0, R_GROUND + uViewAltitude, 0.0 );

  vec3 viewTransmittance;
  vec3 sky = atmosphereRadiance( ro, dir, sun, 1e9, viewTransmittance );
  // Sample ambient sky before the sun disc to keep direct sun radiance out of cloud ambient.
  vec3 skyBase = sky;

  float mu = dot( dir, sun );
  float cosR = cos( uSunAngularRadius );
  if ( mu > cosR - 0.0004 ) {
    float theta = acos( clamp( mu, -1.0, 1.0 ) );
    float r = theta / uSunAngularRadius;
    float edge = 1.0 - smoothstep( 0.97, 1.02, r );
    float md = sqrt( max( 0.0, 1.0 - min( r, 1.0 ) * min( r, 1.0 ) ) );
    vec3 limb = 1.0 - vec3( 0.397, 0.503, 0.652 ) * ( 1.0 - md );
    vec3 discT = sunTransmittance( ro, sun );
    sky += limb * edge * uSunDiscIntensity * discT;
  }

  if ( uNight > 0.001 ) {
    vec3 night = starField( dir ) * smoothstep( -0.02, 0.10, dir.y );
    float mm = dot( dir, normalize( uMoonDir ) );
    float moonR = 0.0085;
    if ( mm > cos( moonR ) - 0.0006 ) {
      float rr = acos( clamp( mm, -1.0, 1.0 ) ) / moonR;
      night += vec3( 1.0, 0.97, 0.90 ) * ( 1.0 - smoothstep( 0.95, 1.03, rr ) ) * uMoonIntensity;
    }
    night += vec3( 0.55, 0.62, 0.85 ) * pow( max( mm, 0.0 ), 220.0 ) * uMoonIntensity * 0.05;
    sky += night * uNight * viewTransmittance;
  }

  float dither = ign( gl_FragCoord.xy, uDitherFrame );

  float ceilL = max( dot( uSkyHorizon, vec3( 0.2126, 0.7152, 0.0722 ) ),
                     dot( uSkyZenith,  vec3( 0.2126, 0.7152, 0.0722 ) ) ) * uCloudContrast;

  // Accumulate the nearer cirrus sheet first so it attenuates the upper sheet.
  float cirrusT = 1.0;
  vec3 cirrus = shadeCirrus( ro, dir, sun, skyBase, ceilL,
      uCirrusHeight, uCirrusAmount, uCirrusOpacity,
      2.6, 1.0, 0.0, cirrusT );
  float cirrusTLow = cirrusT;
  cirrus += shadeCirrus( ro, dir, sun, skyBase, ceilL,
      uCirrusHeight * 1.44, uCirrusAmount * 0.74, uCirrusOpacity * 0.62,
      3.9, 1.5, 137.0, cirrusT ) * cirrusTLow;
  sky = sky * cirrusT + cirrus;

  float cloudT;
  float cloudDist;
  vec3 cloud = marchClouds( ro, dir, sun, dither, cloudT, cloudDist );
  if ( cloudT < 0.999 ) {
    // Attenuate cloud contrast gradually so distant clouds stay visible along the horizon.
    float fade = 1.0 - exp( -cloudDist / 64000.0 );
    vec3 hazeCol = mix( uSkyHorizon, vec3( dot( uSkyHorizon, vec3( 0.2126, 0.7152, 0.0722 ) ) ), 0.60 );
    cloud = mix( cloud, hazeCol * ( 1.0 - cloudT ), fade );
    cloudT = mix( cloudT, 1.0, fade * 0.55 );
    sky = sky * cloudT + cloud;
  }

  // The soft ceiling preserves the sun disc's gradient for bloom and environment lighting.
  sky = max( sky * uIntensity, vec3( 0.0 ) );
  sky = sky / ( 1.0 + sky / uMaxRadiance );
  gl_FragColor = vec4( sky, 1.0 );
}
`

// Solar geometry for a mid-latitude summer afternoon: 10.4 -> high morning,
// 15.2 -> 36 degrees, 17.6 -> golden hour, 19.4 -> below the horizon.
const LATITUDE = THREE.MathUtils.degToRad(45)
const DECLINATION = THREE.MathUtils.degToRad(10)

// -- Sky --

const _v3 = new THREE.Vector3()

interface Uniform<T> {
  value: T
}

interface SkyUniforms {
  [key: string]:
    Uniform<number> | Uniform<THREE.Vector3> | Uniform<THREE.Texture>
  uSunDir: Uniform<THREE.Vector3>
  uSunIrradiance: Uniform<number>
  uMultiScatter: Uniform<number>
  uHazeMulti: Uniform<number>
  uMieG: Uniform<number>
  uTurbidity: Uniform<number>
  uGroundColour: Uniform<THREE.Vector3>
  uIntensity: Uniform<number>
  uMaxRadiance: Uniform<number>
  uViewAltitude: Uniform<number>
  uSunAngularRadius: Uniform<number>
  uSunDiscIntensity: Uniform<number>
  uCloudWeather: Uniform<THREE.DataTexture>
  uCloudNoise: Uniform<THREE.Data3DTexture>
  uCloudCoverage: Uniform<number>
  uCloudDensity: Uniform<number>
  uCloudBase: Uniform<number>
  uCloudThickness: Uniform<number>
  uCloudScale: Uniform<number>
  uCloudOffset: Uniform<THREE.Vector3>
  uCloudAbsorption: Uniform<number>
  uCloudGain: Uniform<number>
  uCloudAmbient: Uniform<number>
  uCloudContrast: Uniform<number>
  uCloudErosion: Uniform<number>
  uSkyZenith: Uniform<THREE.Vector3>
  uSkyHorizon: Uniform<THREE.Vector3>
  uCirrusHeight: Uniform<number>
  uCirrusAmount: Uniform<number>
  uCirrusOpacity: Uniform<number>
  uCirrusGain: Uniform<number>
  uDitherFrame: Uniform<number>
  uNight: Uniform<number>
  uMoonDir: Uniform<THREE.Vector3>
  uMoonIntensity: Uniform<number>
}

export interface SkyOptions {
  timeOfDay?: number
  multiScatter?: number
  hazeMulti?: number
  sunIrradiance?: number
  intensity?: number
  maxRadiance?: number
  altitude?: number
  sunDiscIntensity?: number
  cloudSeed?: number
  cloudCoverage?: number
  cloudDensity?: number
  cloudBase?: number
  cloudThickness?: number
  cloudScale?: number
  cloudAbsorption?: number
  cloudGain?: number
  cloudAmbient?: number
  cloudContrast?: number
  cloudErosion?: number
  cirrusHeight?: number
  cirrusAmount?: number
  cirrusOpacity?: number
  cirrusGain?: number
  windSpeed?: number
  northOffset?: number
}

interface SkyRadianceOptions {
  irradiance: number
  multiScatter: number
  mieG: number
  altitude: number
  turbidity: number
  hazeMulti: number
}

export class Sky {
  uniforms: SkyUniforms
  material: THREE.ShaderMaterial
  envMaterial: THREE.ShaderMaterial
  mesh: THREE.Mesh
  envMesh: THREE.Mesh
  /** Unit vector origin -> sun. Read-only for consumers. */
  sunDirection: THREE.Vector3
  windSpeed: number
  time: number
  northOffset: number
  /** Cached radiance probes, refreshed whenever the sky changes. */
  zenithRadiance: THREE.Color
  horizonRadiance: THREE.Color
  sunHazeRadiance: THREE.Color
  sunTransmittance: THREE.Color
  elevation = 0
  azimuth = 0

  constructor(opts: SkyOptions = {}) {
    const cloudField = createCloudField(opts.cloudSeed ?? 8207)
    this.uniforms = {
      uSunDir: { value: new THREE.Vector3(0.3, 0.55, -0.78).normalize() },
      uSunIrradiance: { value: opts.sunIrradiance ?? 22.0 },
      uMultiScatter: { value: opts.multiScatter ?? 1.35 },
      /** Achromatic aerosol multiple scattering — THE MILKY HORIZON BAND. Carried by the Mie column, so it is ~30x stronger along the skyline than at the zenith and needs no elevation ramp of its own. The JS twin uses the same number. */
      /** 6.2, not 1.6: at 1.6 the band read (146,159,151) on the `wide` frame — saturation 13.0%, i.e. Rayleigh blue straight down into the skyline with no pale band. At 6.2 it is (162,168,159): saturation 8.4%, luminance 166. */
      uHazeMulti: { value: opts.hazeMulti ?? 6.2 },
      uMieG: { value: 0.76 },
      /** Aerosol loading; 2.4 = clean air and is the normalisation reference. */
      uTurbidity: { value: 2.7 },
      uGroundColour: { value: new THREE.Vector3(0.14, 0.13, 0.11) },
      uIntensity: { value: opts.intensity ?? 0.21 },
      uMaxRadiance: { value: opts.maxRadiance ?? 40 },
      uViewAltitude: { value: opts.altitude ?? 220 },

      uSunAngularRadius: { value: 0.0055 },
      // The disc has to be the unambiguously brightest thing in frame — 220
      // lands it at ~21 after the soft ceiling.
      uSunDiscIntensity: { value: opts.sunDiscIntensity ?? 220 },

      uCloudWeather: { value: cloudField.weather },
      uCloudNoise: { value: cloudField.noise },
      uCloudCoverage: { value: opts.cloudCoverage ?? 0.42 },
      uCloudDensity: { value: opts.cloudDensity ?? 0.95 },
      uCloudBase: { value: opts.cloudBase ?? 1750 },
      uCloudThickness: { value: opts.cloudThickness ?? 1500 },
      uCloudScale: { value: opts.cloudScale ?? 1.0 },
      uCloudOffset: { value: new THREE.Vector3() },
      uCloudAbsorption: { value: opts.cloudAbsorption ?? 0.0055 },
      // CLOUD RADIANCE. Scattering albedo scale on the direct term. The march
      // is energy conserving (S * (1 - T), saturating at S) and
      // `uCloudContrast` puts a hard soft-ceiling on top; the old source term
      // divided by the extinction, leaving an albedo of 182 that whited out
      // every sunlit frame.
      uCloudGain: { value: opts.cloudGain ?? 0.52 },
      /** Fraction of the sky's own radiance a cloud parcel scatters back. <= 1. */
      uCloudAmbient: { value: opts.cloudAmbient ?? 1.0 },
      /** Hard ceiling on cloud radiance as a multiple of the brightest sky probe. */
      uCloudContrast: { value: opts.cloudContrast ?? 3.4 },
      /** How hard the detail octaves carve the silhouette. 0 = smooth blobs. */
      uCloudErosion: { value: opts.cloudErosion ?? 1.0 },
      uSkyZenith: { value: new THREE.Vector3(0.12, 0.2, 0.38) },
      uSkyHorizon: { value: new THREE.Vector3(0.5, 0.6, 0.75) },

      // HIGH CIRRUS — a second altitude. One analytic slab at 8.6 km, so the
      // frame has cumulus at 1.75 km AND ice cloud five times higher up, at low
      // opacity.
      uCirrusHeight: { value: opts.cirrusHeight ?? 8600 },
      // 0.50, not 0.62 — this is the amount for the LOWER of two ice sheets and
      // the upper one adds 0.74x of it again; at 0.62 the two tiers closed the
      // dome.
      uCirrusAmount: { value: opts.cirrusAmount ?? 0.5 },
      uCirrusOpacity: { value: opts.cirrusOpacity ?? 0.5 },
      // Direct-scattering albedo scale for the ice sheet — what makes the veil
      // read as white cloud rather than a 4% tint.
      uCirrusGain: { value: opts.cirrusGain ?? 0.2 },

      uDitherFrame: { value: 0 },

      uNight: { value: 0 },
      uMoonDir: { value: new THREE.Vector3(-0.4, 0.6, 0.7).normalize() },
      uMoonIntensity: { value: 14 },
    }

    const materialOptions = {
      uniforms: this.uniforms,
      vertexShader: SKY_VERT,
      fragmentShader: atmosphericSkyFragment,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    }
    this.material = new THREE.ShaderMaterial({
      ...materialOptions,
      // CLOUD_DS_FRAC is the stride as a fraction of the layer thickness; it
      // must stay below the vertical noise wavelength or the deck quantises
      // into slabs. 0.045 is about 85 m through the race's default layer.
      defines: {
        ATMO_STEPS: 16,
        ATMO_LIGHT_STEPS: 5,
        CLOUD_STEPS: 128,
        CLOUD_LIGHT_STEPS: 6,
        // CLOUD_RANGE must cover the whole chord a GRAZING ray cuts through the
        // slab, because the aerial fade no longer completes and can no longer
        // hide a march cut-off (~105 km from 220 m). CLOUD_SKIP_MAX caps the
        // slab-aware EMPTY-SPACE stride multiplier.
        CLOUD_DS_FRAC: '0.045',
        CLOUD_LOD_RATE: '0.000111',
        CLOUD_RANGE: '116000.0',
        CLOUD_SKIP_MAX: '2.6',
      },
      // DEPTH-TESTED, AND DRAWN LAST. The vertex shader emits `gl_Position =
      // p.xyww` (depth exactly 1), so a LEQUAL test against the filled depth
      // buffer rejects every covered pixel before the fragment runs; with the
      // test off this 128-step raymarch ran for all 2.07 M pixels of a 1080p
      // frame.
      depthTest: true,
      toneMapped: true,
    })

    // A cheap twin used only for the PMREM bake. It shares the uniform OBJECTS
    // (not a clone) so the two cannot drift, but compiles with a much lower
    // step count.
    this.envMaterial = new THREE.ShaderMaterial({
      ...materialOptions,
      defines: {
        ATMO_STEPS: 10,
        ATMO_LIGHT_STEPS: 3,
        CLOUD_STEPS: 26,
        CLOUD_LIGHT_STEPS: 2,
        CLOUD_DS_FRAC: '0.34',
        CLOUD_LOD_RATE: '0.000200',
        CLOUD_RANGE: '40000.0',
        CLOUD_SKIP_MAX: '4.0',
      },
      depthTest: false,
      toneMapped: false,
    })

    const geo = new THREE.BoxGeometry(2, 2, 2)
    this.mesh = new THREE.Mesh(geo, this.material)
    this.mesh.frustumCulled = false
    // Opaque list, LAST — the whole point of the depth test above.
    this.mesh.renderOrder = 1000
    this.mesh.name = 'Sky'

    this.envMesh = new THREE.Mesh(geo, this.envMaterial)
    this.envMesh.frustumCulled = false
    this.envMesh.name = 'SkyEnv'

    /** Unit vector origin -> sun. Read-only for consumers. */
    this.sunDirection = this.uniforms.uSunDir.value

    this.windSpeed = opts.windSpeed ?? 9.0 // metres/second of cloud drift
    this.time = 0
    this.northOffset = opts.northOffset ?? 0

    /** Cached radiance probes, refreshed whenever the sky changes. */
    this.zenithRadiance = new THREE.Color()
    this.horizonRadiance = new THREE.Color()
    this.sunHazeRadiance = new THREE.Color()
    this.sunTransmittance = new THREE.Color(1, 1, 1)

    this.setTimeOfDay(opts.timeOfDay ?? 12)
  }

  // -- sun placement --

  /** Position the sun from elevation/azimuth in DEGREES. */
  setSun(elevationDeg: number, azimuthDeg: number): this {
    const phi = THREE.MathUtils.degToRad(90 - elevationDeg)
    const theta = THREE.MathUtils.degToRad(azimuthDeg)
    this.uniforms.uSunDir.value.setFromSphericalCoords(1, phi, theta)
    this.elevation = elevationDeg
    this.azimuth = azimuthDeg
    this._afterSunMove()
    return this
  }

  /** Set clock time (0..24) with real solar geometry for a 45-degree latitude summer day, then retune air clarity for the elevation. */
  setTimeOfDay(hours: number): this {
    const clock = THREE.MathUtils.euclideanModulo(hours, 24)
    const H = THREE.MathUtils.degToRad((clock - 12) * 15)
    const sinEl =
      Math.sin(DECLINATION) * Math.sin(LATITUDE) +
      Math.cos(DECLINATION) * Math.cos(LATITUDE) * Math.cos(H)
    const el = Math.asin(THREE.MathUtils.clamp(sinEl, -1, 1))
    const cosEl = Math.max(1e-4, Math.cos(el))
    let cosA =
      (Math.sin(DECLINATION) - Math.sin(el) * Math.sin(LATITUDE)) /
      (cosEl * Math.cos(LATITUDE))
    cosA = THREE.MathUtils.clamp(cosA, -1, 1)
    // Azimuth from north, mirrored about solar noon.
    let az = THREE.MathUtils.radToDeg(Math.acos(cosA))
    if (H > 0) az = 360 - az
    // Thicker, hazier air near the horizon; ozone does the twilight colour, so
    // turbidity only handles dust/aerosol. Must be set BEFORE setSun(), which
    // refreshes the probes.
    const low = THREE.MathUtils.clamp(
      1 - THREE.MathUtils.radToDeg(el) / 25,
      0,
      1,
    )
    this.uniforms.uTurbidity.value = 2.4 + low * 2.2
    this.uniforms.uMieG.value = 0.74 + low * 0.06

    this.setSun(THREE.MathUtils.radToDeg(el), az + this.northOffset)
    return this
  }

  private _afterSunMove(): void {
    const y = this.sunDirection.y
    // Night ramps in once the sun is a few degrees down (civil twilight).
    this.uniforms.uNight.value = THREE.MathUtils.clamp((-y - 0.02) / 0.16, 0, 1)
    // Keep the moon roughly opposite the sun so night races are cross-lit.
    this.uniforms.uMoonDir.value
      .set(
        -this.sunDirection.x,
        Math.max(0.35, -y * 0.8 + 0.4),
        -this.sunDirection.z,
      )
      .normalize()
    this._refreshProbes()
  }

  private _refreshProbes(): void {
    const sun = this.sunDirection
    const alt = this.uniforms.uViewAltitude.value
    const irr = this.uniforms.uSunIrradiance.value
    const ms = this.uniforms.uMultiScatter.value
    const g = this.uniforms.uMieG.value
    const haze = this.uniforms.uHazeMulti.value
    const opts: SkyRadianceOptions = {
      altitude: alt,
      irradiance: irr,
      multiScatter: ms,
      mieG: g,
      turbidity: this.uniforms.uTurbidity.value,
      hazeMulti: haze,
    }

    sampleSkyRadiance(_v3.set(0, 1, 0), sun, opts, this.zenithRadiance)

    // Horizon average: four cardinal directions relative to the sun azimuth.
    const sx = sun.x
    const sz = sun.z
    const len = Math.hypot(sx, sz) || 1
    const ax = sx / len
    const az = sz / len
    const tmp = new THREE.Color()
    this.horizonRadiance.setRGB(0, 0, 0, THREE.LinearSRGBColorSpace)
    const dirs: ReadonlyArray<readonly [number, number, number]> = [
      [ax, 0.09, az],
      [-ax, 0.09, -az],
      [-az, 0.09, ax],
      [az, 0.09, -ax],
    ]
    for (const d of dirs) {
      sampleSkyRadiance(_v3.set(d[0], d[1], d[2]).normalize(), sun, opts, tmp)
      this.horizonRadiance.add(tmp)
    }
    this.horizonRadiance.multiplyScalar(0.25)

    // The bright lobe just above the sun — the colour aerial perspective picks
    // up when you look into the light.
    sampleSkyRadiance(
      _v3.set(ax, 0.14, az).normalize(),
      sun,
      opts,
      this.sunHazeRadiance,
    )

    atmosphereTransmittance(alt, sun.y, opts.turbidity, this.sunTransmittance)

    const zen = this.zenithRadiance
    const hor = this.horizonRadiance
    this.uniforms.uSkyZenith.value.set(zen.r, zen.g, zen.b)
    this.uniforms.uSkyHorizon.value.set(hor.r, hor.g, hor.b)
  }

  /** Direct sunlight colour (linear, normalised to peak 1) — the real atmospheric transmittance along the sun ray, so sunsets redden correctly. */
  sunColour(target: THREE.Color = new THREE.Color()): THREE.Color {
    const t = this.sunTransmittance
    const m = Math.max(t.r, t.g, t.b, 1e-5)
    return target.setRGB(t.r / m, t.g / m, t.b / m, THREE.LinearSRGBColorSpace)
  }

  /** Relative direct-sun brightness, 0 at/below the horizon and 1 with the sun overhead — luminous transmittance, not a curve fit, so it dims correctly at dusk. */
  sunIntensity(): number {
    if (this.sunDirection.y <= 0.0) return 0
    const t = this.sunTransmittance
    const lum = 0.2126 * t.r + 0.7152 * t.g + 0.0722 * t.b
    // Cosine falloff of the disc plus extinction, normalised to ~1 at zenith.
    return THREE.MathUtils.clamp(lum * 1.06, 0, 1)
  }

  /** Ambient sky tint for the hemisphere fill and fog: hue-accurate, unit level. */
  skyColour(target: THREE.Color = new THREE.Color()): THREE.Color {
    target.copy(this.zenithRadiance).lerp(this.horizonRadiance, 0.55)
    const m = Math.max(target.r, target.g, target.b, 1e-5)
    return target.multiplyScalar(1 / m)
  }

  /** Average sky radiance in the SAME scene-referred units the sky mesh emits (after `uIntensity`) — the number the renderer actually sees. */
  averageLuminance(): number {
    const z = this.zenithRadiance
    const h = this.horizonRadiance
    const lum = (c: THREE.Color): number =>
      0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b
    return (0.45 * lum(z) + 0.55 * lum(h)) * this.uniforms.uIntensity.value
  }

  update(dt: number): void {
    this.time += dt
    const d = this.time * this.windSpeed
    this.uniforms.uCloudOffset.value.set(d, 0, d * 0.42)
    // Slide the IGN dither one frame along its own sequence (period 64);
    // postfx's TAA resolve keeps ~10 frames of history, so the residual
    // averages out instead of burning in.
    this.uniforms.uDitherFrame.value =
      (this.uniforms.uDitherFrame.value + 1) % 64
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    this.material.dispose()
    this.envMaterial.dispose()
    this.uniforms.uCloudWeather.value.dispose()
    this.uniforms.uCloudNoise.value.dispose()
  }
}

// -- JS mirror of the GLSL atmosphere --

type Vec3Tuple = [number, number, number]

function densities(h: number, mie: number, out: Vec3Tuple): Vec3Tuple {
  out[0] = Math.exp(-h / H_RAYLEIGH)
  out[1] = Math.exp(-h / H_MIE) * mie
  out[2] = Math.max(0, 1 - Math.abs(h - 25000) / 15000)
  return out
}

function extinctionOf(od: readonly number[], out: Vec3Tuple): Vec3Tuple {
  for (let i = 0; i < 3; i++) {
    out[i] = Math.exp(
      -(BETA_R[i] * od[0] + BETA_M_E[i] * od[1] + BETA_O[i] * od[2]),
    )
  }
  return out
}

function raySphereIntersection(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  r: number,
  side: -1 | 1,
): number {
  const b = ox * dx + oy * dy + oz * dz
  const c = ox * ox + oy * oy + oz * oz - r * r
  const disc = b * b - c
  if (disc < 0) return -1
  return -b + side * Math.sqrt(disc)
}

const _od: Vec3Tuple = [0, 0, 0]
const _ex: Vec3Tuple = [0, 0, 0]
const _ts: Vec3Tuple = [0, 0, 0]
const _lightDensity: Vec3Tuple = [0, 0, 0]
const _viewDensity: Vec3Tuple = [0, 0, 0]

function transmittanceAt(
  px: number,
  py: number,
  pz: number,
  dx: number,
  dy: number,
  dz: number,
  steps: number,
  out: Vec3Tuple,
  mie: number,
): Vec3Tuple {
  if (raySphereIntersection(px, py, pz, dx, dy, dz, R_GROUND, -1) > 0) {
    out[0] = out[1] = out[2] = 0
    return out
  }
  const t = raySphereIntersection(px, py, pz, dx, dy, dz, R_TOP, 1)
  if (t <= 0) {
    out[0] = out[1] = out[2] = 1
    return out
  }
  const ds = t / steps
  _od[0] = _od[1] = _od[2] = 0
  for (let i = 0; i < steps; i++) {
    const s = (i + 0.5) * ds
    const qx = px + dx * s
    const qy = py + dy * s
    const qz = pz + dz * s
    const d = densities(Math.hypot(qx, qy, qz) - R_GROUND, mie, _lightDensity)
    _od[0] += d[0] * ds
    _od[1] += d[1] * ds
    _od[2] += d[2] * ds
  }
  return extinctionOf(_od, out)
}

/** Transmittance of the whole atmosphere along the sun ray from `altitude`. Used for the key-light colour. */
function atmosphereTransmittance(
  altitude: number,
  sunY: number,
  turbidity: number,
  target: THREE.Color,
): THREE.Color {
  const oy = R_GROUND + altitude
  const dy = sunY
  const dh = Math.sqrt(Math.max(0, 1 - dy * dy))
  const out = transmittanceAt(0, oy, 0, dh, dy, 0, 8, _ts, turbidity / 2.4)
  return target.setRGB(out[0], out[1], out[2], THREE.LinearSRGBColorSpace)
}

/** Sky radiance along `dir` — the JS twin of `atmosphereRadiance()` in the shader. */
function sampleSkyRadiance(
  dir: THREE.Vector3,
  sun: THREE.Vector3,
  opts: SkyRadianceOptions,
  target: THREE.Color,
): THREE.Color {
  const steps = 12
  const lightSteps = 4
  const {
    irradiance: irr,
    multiScatter: ms,
    mieG: g,
    altitude: alt,
    hazeMulti: haze,
  } = opts
  const mie = opts.turbidity / 2.4

  const ox = 0
  const oy = R_GROUND + alt
  const oz = 0
  const dx = dir.x
  const dy = dir.y
  const dz = dir.z

  let tMax = raySphereIntersection(ox, oy, oz, dx, dy, dz, R_TOP, 1)
  const tg = raySphereIntersection(ox, oy, oz, dx, dy, dz, R_GROUND, -1)
  if (tg > 0) tMax = Math.min(tMax, tg)

  const mu = dx * sun.x + dy * sun.y + dz * sun.z
  const pr = (3 / (16 * Math.PI)) * (1 + mu * mu)
  const g2 = g * g
  const pm =
    (1 / (4 * Math.PI)) *
    ((1 - g2) / Math.pow(Math.max(1 + g2 - 2 * g * mu, 1e-4), 1.5))

  const sumR: Vec3Tuple = [0, 0, 0]
  const sumM: Vec3Tuple = [0, 0, 0]
  const od: Vec3Tuple = [0, 0, 0]
  let prev = 0
  for (let i = 0; i < steps; i++) {
    const f1 = (i + 1) / steps
    const t1 = tMax * f1 * f1
    const seg = t1 - prev
    const s = prev + seg * 0.5
    prev = t1
    const px = ox + dx * s
    const py = oy + dy * s
    const pz = oz + dz * s
    const d = densities(Math.hypot(px, py, pz) - R_GROUND, mie, _viewDensity)
    od[0] += d[0] * seg
    od[1] += d[1] * seg
    od[2] += d[2] * seg
    extinctionOf(od, _ex)
    transmittanceAt(px, py, pz, sun.x, sun.y, sun.z, lightSteps, _ts, mie)
    for (let c = 0; c < 3; c++) {
      sumR[c] += d[0] * seg * _ex[c] * _ts[c]
      sumM[c] += d[1] * seg * _ex[c] * _ts[c]
    }
  }

  const out: Vec3Tuple = [0, 0, 0]
  // Same spectrally flat aerosol multiple-scattering term as the GLSL — see
  // `multi` in atmosphereRadiance(). Without it the horizon PROBE (and so the
  // fog colour, cloud ambient and exposure meter) would describe a sky the
  // camera is not looking at.
  for (let c = 0; c < 3; c++) {
    const single = sumR[c] * BETA_R[c] * pr + sumM[c] * BETA_M_S[c] * pm
    const multi =
      (sumR[c] * BETA_R[c] + sumM[c] * BETA_M_S[c] * 0.5) *
        (ms / (4 * Math.PI)) +
      sumM[c] * ((BETA_M_S[1] * haze) / (4 * Math.PI))
    out[c] = (single + multi) * irr
  }
  return target.setRGB(out[0], out[1], out[2], THREE.LinearSRGBColorSpace)
}

/**
 * The environment response every car material shares.
 */

import * as THREE from 'three'

/**
 * The synthetic lower hemisphere, as fractions of the sky's own average
 * radiance (so all four numbers are exposure-, weather- and time-of-day-free).
 *   rgb  tarmac reflectance. Dry asphalt is ~7% and slightly warm; 13% here
 *        because the probe average is a hemisphere mean and the road the car
 *        actually sits on is the SUNLIT part of it.
 *   a    the trackside band: Armco, hoardings, marshal posts and the lower
 *        grandstand. Roughly half the radiance of the horizon sky behind them.
 */
const ENV_GROUND = { value: new THREE.Vector4(0.13, 0.124, 0.118, 0.4) }

/**
 * Probe contrast: [pedestal as a fraction of the sky average, gain, knee].
 *
 * A GAIN ON ITS OWN DOES NOT BUY BANDING — measured, and this is the single most
 * useful number in the file. Sweeping `PAINT_ENV[1]` at 0.42 / 1.00 / 1.60 /
 * 2.40 on `tv` and reading a 20-row luminance profile down the sidepod flank,
 * the peak:trough ratio never moves (1.77 / 1.77 / 1.75 / 1.74) while flank
 * saturation falls 0.34 -> 0.21.
 *
 * Multiplying the probe multiplies the band AND the pedestal under it, so all a
 * gain does is add grey and wash the livery out — exactly what the `front`
 * capture showed (a pink-silver nose from ~0.7 upward).
 *
 * The reason is in the probe. Measured elevations 20-53 deg all sit inside
 * 0.15..0.33 linear, and a vertical flank viewed from a broadcast tower
 * reflects precisely that band — the flattest 1.3:1 slice of the whole sphere.
 * There is no image in it to amplify.
 *
 * So: expand the sky about its own mean instead of scaling it. Subtract a
 * pedestal, apply a modest gain, and the dull mid-sky a nose-on view samples
 * gets DARKER while the high sky a shoulder samples gets brighter — structure
 * without a wash.
 *
 * THIS IS NOT A SECOND EXPOSURE PATH. It is a bounded remap of one texture
 * fetch, its slope is 1.6, and anything already above the knee (sunlit cumulus
 * at ~1.35, the sun disc at ~19) passes through IDENTICALLY, so the brightest
 * thing the car can reflect is unchanged and bloom sees exactly what it saw
 * before. Re-captured `chase` after this landed; no blowout.
 */
const ENV_SKY_CURVE = { value: new THREE.Vector3(0.45, 1.6, 0.9) }

const FORMULA_ENV_GROUND = /* glsl */ `
uniform vec3 apexEnvGain;
uniform vec4 apexGround;
uniform vec3 apexSkyCurve;

vec3 apexSkyContrast( const in vec3 rad, const in vec3 avg ) {
  vec3 e = max( vec3( 0.0 ), ( rad - avg * apexSkyCurve.x ) * apexSkyCurve.y );
  float k = smoothstep( apexSkyCurve.z, apexSkyCurve.z * 2.5, dot( rad, vec3( 0.2126, 0.7152, 0.0722 ) ) );
  return mix( e, rad, k );
}

vec3 apexGroundProbe( const in vec3 rawSky, const in vec3 skyAvg, const in vec3 dir, const in float rough ) {
  vec3 skyRad = apexSkyContrast( rawSky, skyAvg );
  // A polished coat resolves a LINE; a satin surface resolves a gradient. The
  // square keeps the clearcoat (rough ~0.03) at well under a degree of arc while
  // matte carbon (~0.45) softens across a quarter of the hemisphere.
  float soft = 0.014 + rough * rough * 1.35;

  // 1. Below the horizon: tarmac. Dark, slightly warm, and lit by the same sky
  //    the probe already measured, so it needs no CPU-side upkeep.
  float below = smoothstep( -soft, soft, -dir.y );
  vec3 env = mix( skyRad, skyAvg * apexGround.rgb, below );

  // 2. ACROSS the horizon: the trackside furniture. This band is the reason the
  //    number is not simply "sky above, road below". Armco is ~1 m and the
  //    hoardings ~2 m, so from a car's own eye level they cover the first few
  //    degrees ABOVE the horizon as well as hiding the road immediately behind
  //    them — and they are dark. Without it, every near-grazing reflection on
  //    the car returns bright horizon sky, and since Schlick hands a clearcoat
  //    almost all of the environment at grazing incidence, a nose cone seen
  //    head-on turns into the silver-pink smear this file has fought twice. The
  //    band widens with the lobe so a rough surface averages across it.
  float band = exp2( -pow2( ( dir.y - 0.015 ) / max( 0.075, soft ) ) );
#ifdef FORMULA_ENV_DEBUG
  // ?envdbg=1 — false-colour what each pixel's reflection actually SEES.
  // RED = tarmac, GREEN = the trackside band, BLUE = open sky. Use it before
  // believing anything about this function: "the nose is too bright" looks
  // identical whether the nose is mirroring the sky, the horizon or the sun.
  return vec3( below, band * 0.72, max( 0.0, 1.0 - below - band * 0.72 ) ) * 0.5;
#endif
  return mix( env, skyAvg * apexGround.a, band * 0.72 );
}
`

/** `?envdbg=1` paints the reflection classification. See `apexGroundProbe`. */
const ENV_DEBUG = (() => {
  if (typeof location === 'undefined') return 0
  const v = new URLSearchParams(location.search).get('envdbg')
  return v ? parseInt(v, 10) : 0
})()

const ENV_PARS =
  FORMULA_ENV_GROUND +
  THREE.ShaderChunk.envmap_physical_pars_fragment
    .replace(
      'return PI * envMapColor.rgb * envMapIntensity;',
      'return PI * envMapColor.rgb * envMapIntensity * apexEnvGain.x;',
    )
    .replace(
      'return envMapColor.rgb * envMapIntensity;',
      'vec3 apexSkyAvg = textureCubeUV( envMap, vec3( 0.0, 1.0, 0.0 ), 1.0 ).rgb * envMapIntensity;\n' +
        '\t\t\tvec3 apexRad = apexGroundProbe( envMapColor.rgb * envMapIntensity, apexSkyAvg, reflectVec, roughness );\n' +
        // SPECULAR DESATURATION (apexEnvGain.z), and it is the fix for cobalt carbon.
        // A dark, near-black part under an open sky has NO diffuse colour of its own
        // to compete with its own reflection, so whatever hue the probe carries is
        // the hue of the part: measured on `beauty`, the front wing read
        // 10/19/49 (B-R +39, sat 0.79) and setting this material's specular gain to
        // zero took it to 1/1/13 — the cobalt was ENTIRELY the reflected sky, not
        // the albedo and not the ambient (the diffuse gain measured pixel-neutral).
        // Physically the missing term is that an epoxy resin coat over black
        // filament is a broadband dielectric mirror sitting inside a wing box: it
        // sees the underside of the nose, the tyres and the road far more than it
        // sees zenith. Rather than fake that with an occlusion map that does not
        // exist, roll the CHROMA of the reflection toward its own luminance by a
        // per-material amount. Paint keeps its sky colour (z = 0) because a lacquered
        // flank genuinely does mirror a blue sky; carbon does not.
        '\t\t\treturn mix( apexRad, vec3( dot( apexRad, vec3( 0.2126, 0.7152, 0.0722 ) ) ), apexEnvGain.z ) * apexEnvGain.y;',
    )

/**
 * THE REFLECTION IS NOT A LIGHTING KNOB, AND THIS IS WHAT KEEPS THEM APART.
 *
 * `scene.environmentIntensity` does double duty in three: it scales the diffuse
 * IBL irradiance (which IS a lighting quantity — it is the sky's share of the
 * illuminance, and `lighting.js` meters it into the exposure) and it scales the
 * specular IBL radiance (which is an IMAGE — how bright the sky looks reflected
 * in a clearcoat). Round 4's shadow rebalance had to raise the first by 2.15x;
 * every one of the eighteen `specular` numbers below was swept and signed off
 * against the OLD value, so riding that multiplier would have silently retuned
 * all eighteen at once — visible immediately as the nose cone at `front` going
 * blue-violet again.
 *
 * So: the specular gains stay in "environmentIntensity = 1" units and are
 * normalised here, once. Keep this the reciprocal of `Lighting`'s
 * `environmentIntensity` default. The diffuse gain deliberately does NOT get
 * normalised — the ambient fill on the car SHOULD track the sky's real share,
 * and it is what lifts the shadow side of `wheel` and `beauty` with everything
 * else in the frame.
 */
const ENV_SPEC_NORM = 1 / 2.15

/**
 * Retune a patched material's env response in the SAME units `envResponse`
 * takes. `wheels.js` derives five materials by cloning and then rewriting the
 * gain; writing `userData.envGain` by hand bypasses the normalisation above and
 * would leave those five parts reflecting 2.15x harder than every other surface
 * on the car. Use this instead.
 *
 * @param {THREE.Material} mat  a material that has been through `envResponse`
 */
export function setEnvGain<T extends THREE.Material>(
  mat: T,
  diffuse: number,
  specular: number,
  desat?: number,
): T {
  const g = mat.userData && mat.userData.envGain
  if (!g || !g.isVector3) return mat
  g.set(diffuse, specular * ENV_SPEC_NORM, desat ?? g.z)
  return mat
}

/**
 * Give `mat` a real, live environment response.
 *
 * @param {THREE.Material} mat
 * @param {number} diffuse   gain on `getIBLIrradiance` (ambient fill)
 * @param {number} specular  gain on `getIBLRadiance` (the reflection itself)
 * @returns {THREE.Material} `mat`, with `mat.userData.envGain` as the live handle
 *
 * NOTE ON CLONES. `Material.copy()` JSON round-trips `userData` and does not
 * copy own-property `onBeforeCompile`, so a clone silently loses the patch and
 * its `envGain` decays to a plain `{x, y}`. Every clone below is therefore run
 * through `envResponse` again.
 */
export function envResponse<T extends THREE.Material>(
  mat: T,
  diffuse: number,
  specular: number,
  desat = 0,
): T {
  const gain = new THREE.Vector3(diffuse, specular * ENV_SPEC_NORM, desat)
  mat.userData.envGain = gain
  // The two shared probe uniforms, published so a live sweep can reach them
  // (tools/_r5.mjs). They are the SAME objects every patched material uses, so
  // writing one retunes the horizon on the whole car.
  mat.userData.apexGround = ENV_GROUND.value
  mat.userData.apexSkyCurve = ENV_SKY_CURVE.value
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.apexEnvGain = { value: gain }
    // ONE shared uniform object for every patched material on all twenty cars,
    // the same trick `lighting.js` uses for the cascade breaks: retuning the
    // horizon is a single write.
    shader.uniforms.apexGround = ENV_GROUND
    shader.uniforms.apexSkyCurve = ENV_SKY_CURVE
    shader.fragmentShader =
      (ENV_DEBUG ? '#define FORMULA_ENV_DEBUG\n' : '') +
      shader.fragmentShader.replace(
        '#include <envmap_physical_pars_fragment>',
        ENV_PARS,
      )
  }
  mat.customProgramCacheKey = () => 'apexEnvGain'
  // Other modules legitimately clone these (`wheels.js` derives the aero-cover
  // paint from `paintSecondary`, `livery.makeDecalPlane` clones `decal`), and a
  // bare clone would silently drop back to the renderer's 1.0 and stop matching
  // the part it was derived from. Re-patch on the way out, with a FRESH gain
  // vector so the clone can be retuned without dragging the original with it.
  // `specular`, NOT `gain.y` — `gain.y` has already been through ENV_SPEC_NORM
  // and feeding it back in would normalise the clone twice.
  mat.clone = function cloneWithEnv(this: THREE.Material): THREE.Material {
    const c = Object.getPrototypeOf(this).clone.call(this) as THREE.Material
    return envResponse(c, gain.x, specular, gain.z)
  } as unknown as () => T
  return mat
}

/**
 * Dry-track env response for painted bodywork:
 * [ambient, reflection, specular desaturation].
 *
 * THE NUMBER IN THIS FILE WAS NEVER THE NUMBER ON SCREEN. Two measurement bugs
 * fed each other for three rounds:
 *
 * 1. `setWetness()` wrote `paint.userData.envGain.set(PAINT_ENV[0], 0.30)` —
 *    RAW, bypassing `ENV_SPEC_NORM`, where the constructor writes
 *    `0.30 * (1/2.15)`. `capture()` runs the weather state on every staged shot
 *    and `weather.setState` calls `setWetness`, so EVERY capture ever measured
 *    ran at gain 0.30, i.e. 2.15x what this constant claims and 0.645 in
 *    physical (environmentIntensity = 1) units. Both paths now go through
 *    `setEnvGain`, so the constant below is what ships.
 *
 * 2. The sweep that "proved" a gain of TWENTY pixel-identical to a gain of ZERO
 *    poked `userData.envGain` and then called `capture()` — which runs
 *    `setWetness` and overwrites it. Five variants, one frame. Re-run with the
 *    override applied AFTER staging (tools/_r5.mjs), on `beauty`, patch
 *    (900,520,140x40) on the sunlit tub shoulder:
 *
 *        physical gain   0.00      0.645(ship)   6.45
 *        rgb             64/36/32  70/43/46      83/69/76
 *        saturation      0.497     0.387         0.174
 *
 *    It is not inert. It is a live, monotone lever, and 0.30 was simply low.
 *
 * WHY THE FLANK REFLECTION CANNOT SIMPLY BE BIGGER. A tower camera is broadside
 * to the flank, so the incidence is ~30 deg and a DIELECTRIC coat at 30 deg
 * hands back F0 = 0.04, about 5 %; the flank's reflection vector points DOWN
 * into the 13 % tarmac, so the whole term lands at ~0.4 % of the diffuse red
 * under it. There is no sky in that direction to make a band out of. If that
 * band is ever to become legible it needs GEOMETRY (an undercut that lets the
 * lower flank see above the horizon), not a bigger multiplier.
 *
 * On a GRAZING view the same term runs at ~100 % Fresnel and was the "pink
 * smear": swept at `front`, reflection 0.30 clean, 0.45 a trace on the
 * shoulders, 0.60 washing, 0.75 fully magenta. That is what the specular
 * desaturation below is for — it keeps the band bright while taking the blue
 * out of the grazing lobe.
 */
export const PAINT_ENV = [0.94, 0.8, 0.75]
//                  ^ambient  ^reflection  ^specular desaturation
//
// The DESATURATION is what lets the reflection go up 2.7x without the nose cone
// going violet. A metallic basecoat's Fresnel runs to 1.0 at grazing incidence,
// where it stops tinting and hands back the raw sky — and a head-on nose is
// almost entirely grazing, which is the recurring "pink smear". Rolling the
// reflected CHROMA (not its energy) toward luminance leaves
// the band on the flank exactly as bright while taking the blue out of the
// grazing lobe. Measured at `front`, nose patch (770,425,80x55), B-R:
//
//     r4 shipped                                          -102.3
//     metalness 0.54, reflection 0.95, desat 0.00           -64.8   (violet)
//     metalness 0.44, reflection 0.80, desat 0.65           -98.0
//     metalness 0.44, reflection 0.80, desat 0.90          -108.4

/** Gloss carbon: [ambient, reflection, specular desaturation]. */
export const CARBON_ENV = [1.3, 1.1, 0.55]
/**
 * Matte carbon — see the cobalt note on `apexEnvGain.z`.
 *
 * ROUND 6. Round 5 killed the cobalt by taking the weave albedo up an order of
 * magnitude (0.0023..0.0055 linear -> 0.0205..0.0395) and leaning on DIFFUSE for
 * the read. That works at noon and fails at golden hour: a diffuse-dominated
 * surface wears the light's own colour, so `beauty` measured the sunlit endplate
 * at 78.9/61.5/40.8, sat 0.483, luma 63.7 — cardboard. No layup is a luma-64
 * warm tan under any sun.
 *
 * The correction is a rebalance, NOT a return to r4: keep the physical albedo in
 * the shared weave (gloss `carbon`, the rear plane and the mirror pods, still
 * wants it), pull matte carbon's own reflectance down with `carbonMatte.color`,
 * and buy the luminance back on the SPECULAR side where the desaturation lever
 * lives — so the part gets brighter without getting more coloured. Measured on
 * `beauty`, endplate patch (760,610,60,60), with the sunlit-tarmac reference in
 * the same frame at 77.5/64.0/51.9 sat 0.334 as the scene's neutral floor:
 *
 *     r5 shipped                              78.9/61.5/40.8  sat 0.483  Y 63.7
 *     colour 0.55, reflection 1.50, cc 0.72   57.4/44.3/30.5  sat 0.470  Y 46.3
 *     colour 0.40, reflection 1.90, cc 0.80   49.4/38.7/27.9  sat 0.434  Y 40.2
 *     + cool albedo trim (this)               46.9/38.0/29.1  sat 0.378  Y 39.1
 *
 * i.e. luma 63.7 -> 39.1 and the chroma down to within 0.04 of a neutral surface
 * standing in the same light. Below that the sun's own saturation is the floor
 * and the only way past it is to make the carbon actively blue again.
 *
 * WHERE THE FRONT WING'S ELEMENT SEPARATION ACTUALLY COMES FROM. Swept as four
 * live overrides on `front` against a reconstructed r5 in the same page
 * (tools/_r5.mjs), reading `compare.mjs` edge energy on the two front-wing
 * cells, plus the sky-facing floor plate on `beauty` (480,560,90,25):
 *
 *                                          r3c2    r3c3   floor plate Y
 *     r5                                      0       0        118.6
 *     colour trim only                     -5.0 %  -5.9 %        —
 *     + reflection 1.90                    +0.4 %  +2.6 %      149.6
 *     + coat roughness 0.20 -> 0.09        +7.0 %  +9.9 %      175.6
 *     + coat 0.55 -> 0.80  (ships)        +13.8 % +14.1 %      192.8
 *
 * Two things fall out. The darker albedo Fix 2 needs COSTS about six points of
 * element separation on its own, so most of the reflection increase is paying
 * that back rather than adding gloss. And separation and the floor plate are the
 * same term: the blades read against each other because adjacent panels face
 * different parts of the probe, and a flat sky-facing panel is that same probe
 * at full strength. There is no split available from this file — `carbon
 * Matte` is one bucket and the floor, the endplates and the blades are all in
 * it. The plate is a KNOWN, PRE-EXISTING defect (logged in rounds 2 and 3, at
 * 118.6 before this change) and this round makes it worse in exchange for the
 * element separation the review asked for. The real fix is local occlusion: a
 * floor panel lives inside a wing box and sees the underside of the nose, not
 * the zenith, and nothing in `Lighting.envScene` knows that.
 */
export const CARBON_MATTE_ENV = [1.05, 1.9, 0.9]
/** Wet endpoints for the same three, so the ramp in `setWetness` stays monotone. */
export const CARBON_MATTE_WET = [2.1, 0.5]

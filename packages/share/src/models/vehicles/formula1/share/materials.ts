/**
 * FORMULA GP — car material library.
 *
 * One `CarMaterials` bundle per car. The expensive maps are baked once and
 * shared through the asset registry; only colour and a couple of scalars differ
 * between teams, so twenty cars cost twenty small material objects.
 *
 * The goal is to never read as plastic. Every surface here has a real physical
 * story:
 *
 *   paint      pigment + metallic flake under a separate clearcoat lobe, with a
 *              per-texel clearcoat map so swirl marks, fingerprints and dust
 *              break up the reflection. Uniform roughness is the enemy.
 *   carbon     genuine 2x2 twill: 5 mm tows, a bulged cross-section, filament
 *              striations, and an ANISOTROPY MAP whose direction rotates 90 deg
 *              per tow so the specular streaks follow the weave the way real
 *              pre-preg does. Resin clearcoat on top.
 *   metals     anodised aluminium, brushed titanium (anisotropic), and an
 *              Inconel exhaust whose heat tint comes from a real thin-film
 *              iridescence layer rather than a painted-on gradient.
 *   glass      tinted visor / camera lens with iridescence and a clearcoat.
 *   rubber     matte carcass, very low env response, sheen at grazing angles.
 *
 * BODY UV CONVENTION (shared with car/chassis.js and car/livery.js):
 *   u = 0 at the nose tip -> 1 at the rear crash structure (longitudinal)
 *   v = 0 right flank, 0.25 top, 0.50 left flank, 0.75 floor.
 */

export { createCarMaterials } from './materialBundle'
export { type CarMaterials } from './materialTypes'
export { setEnvGain } from './materialEnv'
export { carbonWeaveMaps } from './materialWeave'
export { flakeNormalMap } from './materialMaps'

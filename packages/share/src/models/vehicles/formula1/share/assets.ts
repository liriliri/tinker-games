/**
 * The asset registry now lives one level up, at `models/share/assets.ts`,
 * because it caches far more than cars: every trackside model, material and
 * texture in the tree registers under an `env/*` key here.
 *
 * Re-exported here so the formula1 family keeps its historical import path.
 */
export { assets } from '../../../share/assets'

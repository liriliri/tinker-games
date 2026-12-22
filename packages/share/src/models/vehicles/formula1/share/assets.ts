/**
 * The asset registry now lives in the model runtime, at `lib/models/assets.ts`,
 * because it caches far more than cars: every trackside model, material and
 * texture in the tree registers under an `env/*` key here.
 *
 * Re-exported here so the formula1 family keeps its historical import path.
 */
export { assets } from '../../../../lib/models/assets'

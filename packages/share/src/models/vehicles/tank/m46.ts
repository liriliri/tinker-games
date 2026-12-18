import models from './models'
import { tankDefinition } from './share/definition'
import type { TankKitSpec } from './share/types'

/** M46 Patton — shorter hull, reads as the light / fast silhouette. */
const kit: TankKitSpec = {
  hull: { w: 3.51, h: 1.05, l: 5.96 },
  turret: { w: 2.06, h: 0.68, l: 2.4, z: 0.15 },
  gun: { length: 1.45, radius: 0.075 },
  wheels: 4,
  style: 'patton',
  // Light hull: slim tread, no muzzle brake, rear stowage box.
  fast: true,
  // Cold blue-grey (was toy cyan).
  palette: { body: 0x5a6e78, light: 0x8a9ea8, dark: 0x2a3840 },
}

/** Public model definition — importable on its own. */
export const m46 = tankDefinition(models.m46, kit)

export default kit

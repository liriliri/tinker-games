import models from './models'
import { tankDefinition } from './share/definition'
import type { TankKitSpec } from './share/types'

/** Challenger 2 — chunky British box turret with applique. */
const kit: TankKitSpec = {
  hull: { w: 3.5, h: 1.2, l: 7.5 },
  turret: { w: 2.9, h: 0.78, l: 3.4, z: 0.55 },
  gun: { length: 2.75, radius: 0.11 },
  wheels: 6,
  style: 'challenger',
  // Dark maroon drab (was arcade red/purple).
  palette: { body: 0x6e3c34, light: 0x9a6a58, dark: 0x2e1a18 },
}

/** Public model definition — importable on its own. */
export const challenger2 = tankDefinition(models.challenger2, kit)

export default kit

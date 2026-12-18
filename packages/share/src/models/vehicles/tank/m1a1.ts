import models from './models'
import { tankDefinition } from './share/definition'
import type { TankKitSpec } from './share/types'

/** M1A1 Abrams HC — angular wedge turret and long gun. */
const kit: TankKitSpec = {
  hull: { w: 3.71, h: 1.12, l: 7.89 },
  turret: { w: 3.4, h: 0.7, l: 3.6, z: 0.2 },
  gun: { length: 3.35, radius: 0.1 },
  wheels: 6,
  style: 'abrams',
  // Burnt sienna / rust drab (was neon orange).
  palette: { body: 0x8a5a34, light: 0xb88858, dark: 0x3e2814 },
}

/** Public model definition — importable on its own. */
export const m1a1 = tankDefinition(models.m1a1, kit)

export default kit

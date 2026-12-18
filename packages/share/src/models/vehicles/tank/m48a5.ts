import models from './models'
import { tankDefinition } from './share/definition'
import type { TankKitSpec } from './share/types'

/** M48A5 Patton — faceted cast turret. */
const kit: TankKitSpec = {
  hull: { w: 3.63, h: 1.15, l: 6.93 },
  turret: { w: 2.48, h: 0.72, l: 2.9, z: 0.35 },
  gun: { length: 2.15, radius: 0.09 },
  wheels: 5,
  style: 'patton',
  // Slimmer beam so basic ≠ fast at a glance (both Patton recipes).
  widthScale: 0.78,
  // Weathered armour grey-green (was chrome silver).
  palette: { body: 0x7a7e72, light: 0xa4a89c, dark: 0x3a3e38 },
}

/** Public model definition — importable on its own. */
export const m48a5 = tankDefinition(models.m48a5, kit)

export default kit

import tetra from '../tetra'
import angelfish from '../angelfish'
import butterfly from '../butterflyfish'
import puffer from '../pufferfish'
import lion from '../lionfish'
import sword from '../swordfish'
import shark from '../shark'

export const profiles = {
  tetra,
  angelfish,
  butterfly,
  puffer,
  lion,
  sword,
  shark,
}
export type Species = keyof typeof profiles

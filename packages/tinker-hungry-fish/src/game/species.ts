import { tetra } from 'tinker-share/models/animals/fish/tetra'
import { butterflyfish } from 'tinker-share/models/animals/fish/butterflyfish'
import { pufferfish } from 'tinker-share/models/animals/fish/pufferfish'
import { lionfish } from 'tinker-share/models/animals/fish/lionfish'
import { swordfish } from 'tinker-share/models/animals/fish/swordfish'
import { shark } from 'tinker-share/models/animals/fish/shark'
import { table } from 'tinker-share/lib/i18n'

export const FISH = {
  tetra,
  butterfly: butterflyfish,
  puffer: pufferfish,
  lion: lionfish,
  sword: swordfish,
  shark,
}
export type Species = keyof typeof FISH

type Messages = typeof import('../i18n/en-US.json')

/** The name of a species in the active language. */
export function speciesName(kind: Species): string {
  return table<Messages>().species[kind]
}

export const SPECIES = {
  tetra: {
    min: 0,
    speed: 1.15,
    wave: 0.28,
    rate: 2.6,
    height: 0.32,
  },
  butterfly: {
    min: 21,
    speed: 0.95,
    wave: 0.52,
    rate: 1.6,
    height: 0.6,
  },
  puffer: {
    min: 35,
    speed: 0.67,
    wave: 0.45,
    rate: 1.1,
    height: 0.65,
  },
  lion: {
    min: 50,
    speed: 0.82,
    wave: 0.36,
    rate: 1.5,
    height: 0.43,
  },
  sword: {
    min: 68,
    speed: 1.36,
    wave: 0.15,
    rate: 1.8,
    height: 0.23,
  },
  shark: {
    min: 85,
    speed: 1.06,
    wave: 0.27,
    rate: 1.25,
    height: 0.3,
  },
} satisfies Record<Species, unknown>

const order = (Object.keys(SPECIES) as Species[]).reverse()
export function speciesAt(length: number) {
  return order.find((key) => length >= SPECIES[key].min) ?? 'tetra'
}

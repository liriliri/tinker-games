import map from 'licia/map'
import trim from 'licia/trim'
import type { TankLevel } from '../tanks'

export {
  STAGES,
  formatStageNumber,
  type StageDefinition,
} from 'tinker-share/scenes/tank-battlefield'

/** Expands a bot wave description (`'18*basic'`) into one entry per tank. */
export function parseBotWave(descriptors: string[]): TankLevel[] {
  const wave: TankLevel[] = []
  for (const descriptor of descriptors) {
    const [count, level] = map(descriptor.split('*'), (part) => trim(part))
    const total = Number(count)
    for (let i = 0; i < total; i += 1) {
      wave.push(level as TankLevel)
    }
  }
  return wave
}

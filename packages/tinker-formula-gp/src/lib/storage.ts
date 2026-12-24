import LocalStore from 'licia/LocalStore'
import clamp from 'licia/clamp'
import { DEFAULT_QUALITY, QUALITY } from '../game/rendering/quality'
import {
  DIFFICULTIES,
  LIVERY_LABELS,
  RACE_LAPS,
  STARTING_GRID_OPTIONS,
} from '../game/rules'
import type { FrontEndConfig } from '../game/types'

type Prefs = Omit<FrontEndConfig, 'sessionType' | 'driver'>

const store = new LocalStore('tinker-formula-gp')

export function loadPrefs(defaultLaps: number): Prefs {
  const saved = store.get<Partial<Prefs> | undefined>('prefs') ?? {}

  const { livery, difficulty, laps, gridSlot, hud, volume, assists, quality } =
    saved
  return {
    livery:
      typeof livery === 'number' && Object.hasOwn(LIVERY_LABELS, livery)
        ? livery
        : 0,
    difficulty:
      typeof difficulty === 'string' && Object.hasOwn(DIFFICULTIES, difficulty)
        ? difficulty
        : 'pro',
    laps:
      typeof laps === 'number' && RACE_LAPS.includes(laps) ? laps : defaultLaps,
    gridSlot:
      STARTING_GRID_OPTIONS.find(([slot]) => slot === gridSlot)?.[0] ?? 0,
    hud: typeof hud === 'boolean' ? hud : true,
    volume:
      typeof volume === 'number' && Number.isFinite(volume)
        ? clamp(volume, 0, 1)
        : 0.7,
    assists: typeof assists === 'boolean' ? assists : true,
    quality:
      typeof quality === 'string' && Object.hasOwn(QUALITY, quality)
        ? quality
        : DEFAULT_QUALITY,
  }
}

export function savePrefs({
  livery,
  difficulty,
  laps,
  gridSlot,
  hud,
  volume,
  assists,
  quality,
}: Prefs): void {
  store.set('prefs', {
    livery,
    difficulty,
    laps,
    gridSlot,
    hud,
    volume,
    assists,
    quality,
  })
}

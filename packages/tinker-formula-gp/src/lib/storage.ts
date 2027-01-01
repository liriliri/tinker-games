import { fullGrid } from '../game/car/teams'
import LocalStore from 'licia/LocalStore'
import clamp from 'licia/clamp'
import isBool from 'licia/isBool'
import isFinite from 'licia/isFinite'
import isNum from 'licia/isNum'
import isStr from 'licia/isStr'
import { AA_MODES, DEFAULT_QUALITY, QUALITY } from '../game/rendering/quality'
import { DEFAULT_WEATHER_ID, isWeatherId } from '../game/rendering/weather'
import { DEFAULT_TRACK_ID, TRACKS } from 'tinker-share/scenes/track'
import {
  CAR_PALETTES,
  DIFFICULTIES,
  LIVERY_LABELS,
  RACE_LAPS,
  STARTING_GRID_OPTIONS,
} from '../game/rules'
import type { FrontEndConfig } from '../game/types'

type Prefs = Omit<FrontEndConfig, 'sessionType'>

const store = new LocalStore('tinker-formula-gp')

export function loadPrefs(defaultLaps: number): Prefs {
  const saved = store.get<Partial<Prefs> | undefined>('prefs') ?? {}

  const {
    driver,
    palette,
    trackId,
    weather,
    livery,
    difficulty,
    laps,
    gridSlot,
    hud,
    volume,
    quality,
    antiAliasing,
  } = saved
  return {
    driver: isNum(driver) && Object.hasOwn(fullGrid(), driver) ? driver : 0,
    palette:
      isNum(palette) && Object.hasOwn(CAR_PALETTES, palette) ? palette : 0,
    trackId:
      isStr(trackId) && TRACKS.some((tr) => tr.id === trackId)
        ? trackId
        : DEFAULT_TRACK_ID,
    weather: isWeatherId(weather) ? weather : DEFAULT_WEATHER_ID,
    livery: isNum(livery) && Object.hasOwn(LIVERY_LABELS, livery) ? livery : 0,
    difficulty:
      isStr(difficulty) && Object.hasOwn(DIFFICULTIES, difficulty)
        ? difficulty
        : 'pro',
    laps: isNum(laps) && RACE_LAPS.includes(laps) ? laps : defaultLaps,
    gridSlot:
      STARTING_GRID_OPTIONS.find(([slot]) => slot === gridSlot)?.[0] ?? 0,
    hud: isBool(hud) ? hud : true,
    volume: isNum(volume) && isFinite(volume) ? clamp(volume, 0, 1) : 0.7,
    antiAliasing: AA_MODES.find((mode) => mode === antiAliasing) ?? 'auto',
    quality:
      quality === 'auto' || (isStr(quality) && Object.hasOwn(QUALITY, quality))
        ? quality
        : DEFAULT_QUALITY,
  }
}

export function savePrefs({
  driver,
  palette,
  trackId,
  weather,
  livery,
  difficulty,
  laps,
  gridSlot,
  hud,
  volume,
  quality,
  antiAliasing,
}: Prefs): void {
  store.set('prefs', {
    driver,
    palette,
    trackId,
    weather,
    livery,
    difficulty,
    laps,
    gridSlot,
    hud,
    volume,
    quality,
    antiAliasing,
  })
}

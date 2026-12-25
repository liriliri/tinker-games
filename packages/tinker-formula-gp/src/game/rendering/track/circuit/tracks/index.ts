/** Registry of selectable circuits loaded from per-track JSON definitions. */
import type { TrackDefinition } from '../types'
import formulaInternational from './formula_international.json'
import spielberg from './spielberg.json'
import monaco from './monaco.json'
import istanbulPark from './istanbul_park.json'
import watkinsGlen from './watkins_glen.json'
import chang from './chang.json'
import okayama from './okayama.json'
import oschersleben from './oschersleben.json'
import rwandaOfficial from './rwanda_official.json'
import roadAmerica from './road_america.json'

export const DEFAULT_TRACK_ID = 'formula_international'

export const FORMULA_INTERNATIONAL_TRACK =
  formulaInternational as TrackDefinition

export const TRACKS: readonly TrackDefinition[] = [
  FORMULA_INTERNATIONAL_TRACK,
  spielberg as TrackDefinition,
  monaco as TrackDefinition,
  istanbulPark as TrackDefinition,
  watkinsGlen as TrackDefinition,
  chang as TrackDefinition,
  okayama as TrackDefinition,
  oschersleben as TrackDefinition,
  rwandaOfficial as TrackDefinition,
  roadAmerica as TrackDefinition,
]

export function getTrackDefinition(id?: string | null): TrackDefinition {
  if (!id) return FORMULA_INTERNATIONAL_TRACK
  return TRACKS.find((t) => t.id === id) ?? FORMULA_INTERNATIONAL_TRACK
}

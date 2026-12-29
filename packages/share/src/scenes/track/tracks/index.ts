/** Registry of selectable circuits loaded from per-track JSON definitions. */
import type { TrackDefinition } from '../types'
import spielberg from './spielberg.json'
import istanbulPark from './istanbul_park.json'
import watkinsGlen from './watkins_glen.json'
import roadAmerica from './road_america.json'
import chang from './chang.json'
import leMans82 from './le_mans_82.json'
import willowSprings from './willow_springs.json'
import qiddiya from './qiddiya.json'
import sebring from './sebring.json'
import daytona from './daytona.json'

export const DEFAULT_TRACK_ID = 'spielberg'

export const DEFAULT_TRACK = spielberg as TrackDefinition

export const TRACKS: readonly TrackDefinition[] = [
  DEFAULT_TRACK,
  istanbulPark as TrackDefinition,
  watkinsGlen as TrackDefinition,
  roadAmerica as TrackDefinition,
  chang as TrackDefinition,
  leMans82 as TrackDefinition,
  willowSprings as TrackDefinition,
  qiddiya as TrackDefinition,
  sebring as TrackDefinition,
  daytona as TrackDefinition,
]

export function getTrackDefinition(id?: string | null): TrackDefinition {
  if (!id) return DEFAULT_TRACK
  return TRACKS.find((t) => t.id === id) ?? DEFAULT_TRACK
}

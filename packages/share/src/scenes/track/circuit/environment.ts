import type { TrackCategory, TrackDefinition, TrackEnvironment } from './types'

const classic: TrackEnvironment = {
  terrain: 'countryside',
  trees: 'broadleaf',
  vegetationDensity: 1,
  timeOfDay: 'day',
}

const presets: Record<TrackCategory, TrackEnvironment> = {
  classic,
  desert: {
    ...classic,
    terrain: 'desert',
    trees: 'none',
    vegetationDensity: 0,
  },
  city: { ...classic, terrain: 'plain', vegetationDensity: 0.25 },
  airfield: { ...classic, terrain: 'plain', vegetationDensity: 0.15 },
  speedway: { ...classic, terrain: 'plain', vegetationDensity: 0.2 },
}

export function resolveTrackEnvironment(
  track?: Pick<TrackDefinition, 'category' | 'environment'>,
): TrackEnvironment {
  return { ...presets[track?.category ?? 'classic'], ...track?.environment }
}

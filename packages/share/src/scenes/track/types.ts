/** Authored layout, sampled track and ribbon-buffer types. */
import * as THREE from 'three'
type KerbKind = 'none' | 'standard' | 'apex' | 'negative'

export interface LayoutVertex {
  name: string
  x: number
  z: number
  y: number
  r: number
  width: number
  kerb: KerbKind
  bank?: number
  sausage?: boolean
  negative?: boolean
}

/** One sampled station of the centreline — the source of truth for the track. */
export interface Sample {
  s: number
  position: THREE.Vector3
  tangent: THREE.Vector3
  right: THREE.Vector3
  up: THREE.Vector3
  curvature: number
  banking: number
  racing: number
  width: number
  corner: number
}

export interface CornerInfo {
  index: number
  layoutIndex: number
  name: string
  number: number
  sIn: number
  sOut: number
  sApex: number
  length: number
  radius: number
  side: number
  peakCurvature: number
  bank: number
  width: number
  kerb: KerbKind
  sausage: boolean
  negative: boolean
}

export type TrackCategory =
  'classic' | 'desert' | 'city' | 'airfield' | 'speedway'

export interface TrackEnvironment {
  terrain: 'alpine' | 'hills' | 'countryside' | 'plain' | 'desert' | 'coastal'
  trees: 'broadleaf' | 'pine' | 'none'
  vegetationDensity: number
  season?: 'autumn'
  timeOfDay: 'day' | 'night'
}

/** Reference layout statistics. Length and width also constrain the generated course. */
export interface TrackReference {
  layout: string
  city: string
  direction: 'clockwise' | 'anticlockwise'
  lengthM: number
  turnCount: number
  baseAltitudeM: number
  roadWidthM?: { min: number; max: number }
  elevationChangeM?: number
  pitboxes?: number
  pitLimitKmh?: number
}

export interface TrackDefinition {
  id: string
  nameKey: string
  country?: string
  street?: boolean
  category?: TrackCategory
  environment?: Partial<TrackEnvironment>
  reference?: TrackReference
  startCorner: number
  startBefore: number
  /** Pit wall span in metres relative to start/finish, with a taper at each end. */
  pitLane?: { start: number; length: number; taper: number }
  /** Grandstand rows around the start straight, at signed metres from start/finish. */
  startGrandstands?: readonly {
    s: number
    mods: number
    side: -1 | 1
    out?: number
  }[]
  /** Landmarks at signed metres from the start line and the circuit centreline. */
  landmarks?: readonly {
    kind: 'ferris-wheel'
    s: number
    lateral: number
    /** Degrees of rotation from facing the nearby track. */
    yaw?: number
  }[]
  vertices: readonly LayoutVertex[]
}

export interface FilletCorner {
  cur: LayoutVertex
  start: THREE.Vector2
  end: THREE.Vector2
  centre: THREE.Vector2
  radius: number
  a0: number
  sweep: number
  turn: number
  side: number
}

export interface FilletResult {
  pts: THREE.Vector2[]
  owner: number[]
  corners: FilletCorner[]
  cum: Float32Array
  perimeter: number
}

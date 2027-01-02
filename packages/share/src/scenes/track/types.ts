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

export interface GrandstandPlacement {
  /** Signed metres from start/finish line. */
  s: number
  /** Number of grandstand modules. */
  mods: number
  /** Side of the track relative to driving direction: -1 = left, 1 = right. */
  side: -1 | 1
  /** Extra outward setback in metres from the barrier edge. */
  out?: number
  /** Optional real-world grandstand name. */
  name?: string
}

export interface BridgePlacement {
  kind: 'pedestrian' | 'sponsor'
  /** Signed metres from start/finish line. */
  s: number
  /** Optional label/name of the real-world bridge. */
  name?: string
}

export interface AccessSitePlacement {
  /** 'infield' = paddock & infield road entry; 'exterior' = main external access road. */
  role: 'infield' | 'exterior'
  /** Signed metres from start/finish line. */
  s: number
  /** Side of the track relative to driving direction: -1 = left, 1 = right. */
  side: -1 | 1
  /** Distance from centreline to the block origin in metres. */
  setback: number
  /** Optional paddock footprint (infield only). */
  paddock?: { width: number; depth: number }
  /** Optional roadside extra plot (exterior only). */
  extra?: 'hotel' | 'parking' | 'none'
  /** Side of the block for the primary plot: -1 or 1. */
  plotSide?: -1 | 1
  /** Optional label for the real-world access zone. */
  name?: string
}

export interface FacilityPlacement {
  kind: 'hotel' | 'team-garage' | 'warehouse' | 'reception' | 'parking'
  /** Signed metres from start/finish line. */
  s: number
  /** Signed lateral offset from centreline in metres (- = left, + = right). */
  lateral: number
  /** Degrees of rotation from facing the nearby track. */
  yaw?: number
  /** Optional width / depth override (used by parking). */
  width?: number
  depth?: number
  /** Garage bay count (3, 4 or 5; defaults to 4). */
  bays?: number
  /** Optional real-world facility name. */
  name?: string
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
  /** Grandstands around the circuit, at signed metres from start/finish. */
  grandstands?: readonly GrandstandPlacement[]
  /** Over-track pedestrian and sponsor bridges at signed metres from start/finish. */
  bridges?: readonly BridgePlacement[]
  /** Infield paddock and exterior access road sites. */
  accessSites?: readonly AccessSitePlacement[]
  /** Major fixed facilities (hotels, garages, warehouses, receptions, parking lots). */
  facilities?: readonly FacilityPlacement[]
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

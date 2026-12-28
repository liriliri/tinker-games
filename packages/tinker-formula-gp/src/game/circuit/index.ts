/**
 * Circuit geometry and sampling: `samples[]` is the source of truth for physics,
 * AI, cameras, HUD and environment placement.
 * Coordinates are metres, +Y up, right-handed: `tangent` is travel direction,
 * `right = tangent x up` is the driver's right, `s` is arc length from the
 * start/finish line, and `curvature` is positive when the track turns right.
 */
import * as THREE from 'three'
import { TRACK_WIDTH } from './layout'
import { getTrackDefinition } from './tracks'
import type {
  CircuitOptions,
  CornerInfo,
  DrsZone,
  FilletCorner,
  GridSlot,
  NearestResult,
  Sample,
  TrackDefinition,
} from './types'
import { circuitPathPart } from './path'
import { circuitRacingPart } from './racing'
import { circuitSurfacePart } from './surface'
import { circuitKerbsPart } from './kerbs'
import { circuitQueryPart } from './query'

export class Circuit {
  track: TrackDefinition
  id: string
  nameKey: string
  halfWidth: number
  group: THREE.Group
  samples: Sample[]
  corners: CornerInfo[]
  length: number
  step!: number
  drsZones: DrsZone[]
  sectorStarts!: number[]
  brakeProfile?: Float32Array
  _grid: Map<string, number[]>
  _cell!: number
  _built: boolean
  _repaveA?: number
  _repaveB?: number

  constructor(opts: CircuitOptions = {}) {
    this.track = opts.track ?? getTrackDefinition(opts.trackId)
    this.id = this.track.id
    this.nameKey = this.track.nameKey
    this.halfWidth =
      (opts.width ?? this.track.reference?.roadWidthM?.max ?? TRACK_WIDTH) / 2
    this.group = new THREE.Group()
    this.group.name = 'Circuit'
    this.samples = []
    this.corners = []
    this.length = 0
    this.drsZones = []
    this._grid = new Map<string, number[]>()
    this._built = false
  }

  prepareLayout(): void {
    if (this.samples.length) return
    this._buildPath()
    this._findDrsZones()
  }

  build(): THREE.Group {
    if (this._built) return this.group
    this.prepareLayout()
    this._computeRacingLine()
    this._computeSpeedProfile()
    this.group.add(this._buildRoad())
    this.group.add(this._buildKerbs())
    this.group.add(this._buildLines())
    this.group.add(this._buildStartLine())
    this._built = true
    return this.group
  }
}

interface CircuitParts {
  _buildPath(): void
  _assignCorners(
    samples: Sample[],
    pts: THREE.Vector2[],
    owner: number[],
    cum: Float32Array,
    perimeter: number,
  ): void
  _buildElevation(samples: Sample[]): void
  _buildFrames(samples: Sample[]): void
  _buildWidthAndBanking(samples: Sample[], corners: FilletCorner[]): void
  _rotateStart(): void
  _buildCornerTable(corners: FilletCorner[]): void
  _buildSpatialIndex(): void
  _crossSlope(sample: Sample, lateral: number): number
  _computeRacingLine(): void
  _computeSpeedProfile(): void
  _findDrsZones(): void
  _trackMaterial(): THREE.MeshStandardMaterial
  _buildRoad(): THREE.Mesh
  _buildLines(): THREE.Mesh
  _buildStartLine(): THREE.Group
  _buildKerbs(): THREE.Group
  wrapS(s: number): number
  sampleIndex(s: number): number
  sampleAt(s: number, out?: Sample): Sample
  pointAt(
    s: number,
    lateral?: number,
    lift?: number,
    out?: THREE.Vector3,
  ): THREE.Vector3
  curvatureAt(s: number): number
  racingLineOffset(s: number): number
  nearest(p: THREE.Vector3, hintS?: number): NearestResult
  sectorOf(s: number): number
  drsZoneAt(s: number): DrsZone | null
  gridSlot(i: number): GridSlot
  surfaceHeightAt(x: number, z: number): number
}

export interface Circuit extends CircuitParts {}

Object.assign(
  Circuit.prototype,
  circuitPathPart,
  circuitRacingPart,
  circuitSurfacePart,
  circuitKerbsPart,
  circuitQueryPart,
)

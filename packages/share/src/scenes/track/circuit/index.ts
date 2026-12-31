/**
 * Circuit geometry and sampling: `samples[]` is the source of truth for physics,
 * AI, cameras, HUD and environment placement.
 * Coordinates are metres, +Y up, right-handed: `tangent` is travel direction,
 * `right = tangent x up` is the driver's right, `s` is arc length from the
 * start/finish line, and `curvature` is positive when the track turns right.
 */
import * as THREE from 'three'
import { getTrackDefinition } from '../index'
import { CircuitLayout } from '../circuitLayout'
import type {
  CircuitOptions,
  DrsZone,
  GridSlot,
  NearestResult,
  Sample,
} from './types'
import { circuitSurfacePart } from './surface'
import { circuitKerbsPart } from './kerbs'
import { circuitQueryPart } from './query'

export class Circuit extends CircuitLayout {
  id: string
  nameKey: string
  readonly detail: 'high' | 'low'
  group = new THREE.Group()
  _built = false
  _repaveA?: number
  _repaveB?: number

  constructor(opts: CircuitOptions = {}) {
    super(opts.track ?? getTrackDefinition(opts.trackId), opts.width)
    this.id = this.track.id
    this.nameKey = this.track.nameKey
    this.detail = opts.detail ?? 'high'
    this.group.name = 'Circuit'
    if (opts.layout) this.restoreLayout(opts.layout)
  }

  build(): THREE.Group {
    if (this._built) return this.group
    this.prepareRacing()
    this.group.add(this._buildRoad())
    this.group.add(this._buildKerbs())
    this.group.add(this._buildLines())
    this.group.add(this._buildStartLine())
    this._built = true
    return this.group
  }
}

interface CircuitParts {
  _trackMaterial(): THREE.MeshStandardMaterial
  _buildRoad(): THREE.Mesh
  _buildLines(): THREE.Mesh
  _buildStartLine(): THREE.Group
  _buildKerbs(): THREE.Group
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
  circuitSurfacePart,
  circuitKerbsPart,
  circuitQueryPart,
)

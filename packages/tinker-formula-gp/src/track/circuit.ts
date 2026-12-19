/**
 * FORMULA GP — circuit geometry and the track sampling API.
 *
 * "Vallonde International" is an original 5.7 km Grand Prix layout with the
 * character of Spa / Silverstone / Suzuka: a long pit straight, a plunge into a
 * compression followed by a steep uphill sweep, a 700 m back straight, a banked
 * right-hander and a slow-corner sector.
 *
 * The layout is authored as a closed polygon of named corner vertices, each
 * rounded with a tangent circular fillet — exactly how a real layout is drawn —
 * so the loop always closes and every corner has a plausible radius. That
 * polyline is resampled at a fixed arc-length step into `samples[]`, which is
 * THE source of truth for physics, AI, cameras, HUD and environment placement.
 *
 * COORDINATES: metres, +Y up, right-handed. For a sample, `tangent` is the
 * direction of travel, `right` = tangent x up (the driver's right hand), `s` is
 * arc length in metres from the start/finish line, and `curvature` is positive
 * when the track turns right.
 *
 * CROSS-SLOPE. The surface height at a lateral offset is
 *     dy = -|lateral| / halfWidth * CROWN + banking * lateral * 0.5
 * `banking` is NEGATIVE in a right-hand corner, so the outside edge rises.
 * `environment.js` duplicates this expression for the run-off apron and the
 * carved terrain — keep the two in step.
 *
 * PUBLIC API — see CONTRACT.md §3. Everything the old API promised still holds;
 * `widthAt`, `surfaceAt`, `corners`, `cornerAt`, `brakingAt`, `speedAt`,
 * `elevationAt` and `gradientAt` are additions.
 */
import * as THREE from 'three'
import { clamp } from 'tinker-share/lib/math'
import { TRACK_WIDTH } from './circuitLayout'
import type {
  CircuitOptions,
  CornerInfo,
  DrsZone,
  FilletCorner,
  GridSlot,
  NearestResult,
  Sample,
  SurfaceProbe,
} from './circuitTypes'
import { circuitPathPart } from './circuitPath'
import { circuitRacingPart } from './circuitRacing'
import { circuitSurfacePart } from './circuitSurface'
import { circuitKerbsPart } from './circuitKerbs'
import { circuitQueryPart } from './circuitQuery'
// ---------------------------------------------------------------------------
// Staging the field
// ---------------------------------------------------------------------------

/** The slice of a circuit the lane helper needs. */
interface LaneCircuit {
  halfWidth: number
  racingLineOffset(s: number): number
}

/**
 * A lateral offset that keeps a car inside the white line.
 *
 * KEEP THE FIELD ON THE ROAD. A fixed +-1.6 m offset from the racing line
 * puts a car on the kerb wherever the line runs near the edge (the line
 * reaches +-5 m on a 7.6 m half-width), which is exactly where every capture
 * stages them. Parked on a kerb, the FX layer sees `kerbBand` for twenty cars
 * at once and turns the corner into a firework display, and the physics is
 * fighting for grip it does not have. Offset TOWARD the centre of the road
 * and clamp well inside the white line.
 *
 * `side` is +1 for the right of the racing line, -1 for the left.
 */
export function laneOffset(
  circuit: LaneCircuit,
  at: number,
  side: number,
): number {
  const line = circuit.racingLineOffset(at)
  const room = Math.max(0, circuit.halfWidth - 1.5)
  const off =
    side * 1.7 * (Math.abs(line) > room * 0.55 ? -Math.sign(line) * side : 1)
  return clamp(line + off, -room, room)
}
// ---------------------------------------------------------------------------

export class Circuit {
  halfWidth: number
  group: THREE.Group
  samples: Sample[]
  corners: CornerInfo[]
  length: number
  step!: number
  drsZones: DrsZone[]
  sectorLengths!: number[]
  sectorStarts!: number[]
  speedProfile?: Float32Array
  brakeProfile?: Float32Array
  curve?: THREE.CatmullRomCurve3
  startIndexOffset?: number
  _grid: Map<string, number[]>
  _cell!: number
  _built: boolean
  _repaveA?: number
  _repaveB?: number

  constructor(opts: CircuitOptions = {}) {
    this.halfWidth = (opts.width ?? TRACK_WIDTH) / 2
    this.group = new THREE.Group()
    this.group.name = 'Circuit'
    this.samples = []
    this.corners = []
    this.length = 0
    this.drsZones = []
    this._grid = new Map<string, number[]>()
    this._built = false
  }

  // -- construction ---------------------------------------------------------

  build(): THREE.Group {
    if (this._built) return this.group
    this._buildPath()
    this._computeRacingLine()
    this._computeSpeedProfile()
    this._findDrsZones()
    this.group.add(this._buildRoad())
    this.group.add(this._buildKerbs())
    this.group.add(this._buildLines())
    this.group.add(this._buildStartLine())
    this._built = true
    return this.group
  }
}

export interface CircuitParts {
  _buildPath(): void
  _assignCorners(
    samples: Sample[],
    pts: THREE.Vector2[],
    owner: number[],
    cum: Float32Array,
    perimeter: number,
  ): void
  _buildElevation(samples: Sample[], corners: FilletCorner[]): void
  _buildFrames(samples: Sample[]): void
  _buildWidthAndBanking(samples: Sample[], corners: FilletCorner[]): void
  _rotateStart(corners: FilletCorner[]): void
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
  frameAt(s: number): Sample
  pointAt(
    s: number,
    lateral?: number,
    lift?: number,
    out?: THREE.Vector3,
  ): THREE.Vector3
  curvatureAt(s: number): number
  racingLineOffset(s: number): number
  racingLinePoint(s: number, lift?: number, out?: THREE.Vector3): THREE.Vector3
  widthAt(s: number): number
  elevationAt(s: number): number
  gradientAt(s: number): number
  brakingAt(s: number): number
  speedAt(s: number): number
  surfaceAt(s: number, lateral: number): SurfaceProbe
  cornerAt(s: number, slack?: number): CornerInfo | null
  nextCorner(s: number): CornerInfo | null
  nearest(p: THREE.Vector3, hintS?: number): NearestResult
  onTrack(lateral: number, s?: number): boolean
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

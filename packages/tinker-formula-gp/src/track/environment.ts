/**
 * FORMULA GP — everything around the racing surface.
 *
 * The corridor model
 * ------------------
 * Every trackside object is placed off ONE per-sample corridor description
 * (`_computeCorridor`), low-pass filtered along `s` so the run-off breathes
 * open at fast corners. Per sample and side:
 *
 *     runoff   metres of paved/gravel run-off beyond the road verge
 *     margin   metres of grass between the run-off and the barrier
 *     barrier  lateral distance of the barrier face from the centreline
 *     tail     metres of sculpted grass kept beyond the barrier
 *     carve    lateral extent the open-country terrain is held down to
 *     type     ARMCO | TECPRO | TYRES | WALL
 *
 * Every consumer (run-off ribbon, grass verge, barrier, hoardings, catch fence,
 * terrain carve, grandstands, marshal posts) reads the same numbers. That is
 * what guarantees no gaps, steps or z-fights between them.
 *
 * Orientation rule for trackside furniture: a piece that must FACE the track
 * uses the basis `(-side*tangent, up, -side*right)`. That is right-handed for
 * both sides (a basis of `(tangent, up, -right)` is mirrored and silently
 * corrupts `setFromRotationMatrix`).
 *
 * Everything repeated is instanced or merged; the trackside furniture is cut
 * into arcs (`CHUNKS`) so the frustum can reject most of it.
 *
 * PUBLIC API
 *   new Environment(circuit, { detail })
 *   env.build()               -> THREE.Group
 *   env.update(dt)            crowd / flag / grass animation (call per frame)
 *   env.group
 *   env.terrainHeightAt(x, z) -> y
 *   env.corridorAt(s, side)   -> { runoff, margin, barrier, tail, type }
 *   env.setStartLights(n)     0..5 columns lit, 0 = all out (race start)
 *   env.grandstands / env.barriers / env.crowd / env.startLights
 */
import * as THREE from 'three'
import { makeRng, hashSeed } from 'tinker-share/lib/rng'
import type { Rng } from 'tinker-share/lib/rng'
import type {
  BaseField,
  Bounds2D,
  CorridorData,
  CorridorInfo,
  EnvironmentCircuit,
  EnvironmentCircuitNearest,
  EnvironmentCircuitSample,
  EnvironmentDetail,
  EnvironmentOptions,
  FlagPlacement,
  PersonPlacement,
  RailPostPlacement,
  StandPlacement,
  TecproPlacement,
  TracksidePost,
} from './environmentCommon'
import { terrainPart } from './parts/terrain'
import { tracksidePart } from './parts/trackside'
import { standsPart } from './parts/stands'
import { pitlanePart } from './parts/pitlane'
import { signagePart } from './parts/signage'
import { sceneryPart } from './parts/scenery'
export class Environment {
  circuit: EnvironmentCircuit
  detail: EnvironmentDetail
  group: THREE.Group
  rng: Rng
  grandstands: THREE.Object3D[]
  barriers: THREE.Object3D[]
  animated: { value: number }[]
  crowd?: THREE.InstancedMesh
  startLights?: THREE.InstancedMesh
  corr!: CorridorData
  trackBox!: Bounds2D
  meanY!: number
  bounds!: Bounds2D
  centre!: THREE.Vector3
  radius!: number
  pitFrom!: number
  pitTo!: number
  _field!: BaseField
  _stands?: StandPlacement[]
  _people: PersonPlacement[]
  _time: number

  constructor(circuit: EnvironmentCircuit, o: EnvironmentOptions = {}) {
    this.circuit = circuit
    this.detail = o.detail ?? 'high'
    this.group = new THREE.Group()
    this.group.name = 'Environment'
    this.rng = makeRng(hashSeed('environment'))
    this.grandstands = []
    this.barriers = []
    this.animated = []
    this._people = []
    this._time = 0
  }

  build(): THREE.Group {
    this._computeBounds()
    this._computeCorridor()
    this._buildBaseField()

    this.group.add(this._buildTerrain())
    this.group.add(this._buildRunOff())
    this.group.add(this._buildVerge())
    this.group.add(this._buildServiceRoad())
    this.group.add(this._buildRunOffPaint())
    this.group.add(this._buildTrackside())
    this.group.add(this._buildTyreWalls())
    this.group.add(this._buildGrandstands())
    this.group.add(this._buildCrowd())
    this.group.add(this._buildPitLane())
    this.group.add(this._buildGantries())
    this.group.add(this._buildSignage())
    this.group.add(this._buildMarshalPosts())
    this.group.add(this._buildTowers())
    this.group.add(this._buildTracksideFurniture())
    this.group.add(this._buildSpectatorEstate())
    this.group.add(this._buildGrassTufts())
    this.group.add(this._buildTrees())
    this.group.add(this._buildFarLandscape())
    this.group.add(this._buildDistantBuildings())
    this.group.add(this._buildPeople())
    return this.group
  }

  update(dt: number): void {
    this._time += dt
    for (const u of this.animated) u.value = this._time
  }
}

export interface EnvironmentParts {
  _faceTrack(
    sm: EnvironmentCircuitSample,
    side: number,
    q?: THREE.Quaternion,
  ): THREE.Quaternion
  _alongTrack(
    sm: EnvironmentCircuitSample,
    q?: THREE.Quaternion,
  ): THREE.Quaternion
  _computeBounds(): void
  _ci(i: number, side: number): number
  _computeCorridor(): void
  corridorAt(s: number, side: number): CorridorInfo
  _apron(ck: number): number
  _edgeY(sm: EnvironmentCircuitSample, lat: number): number
  _vergeY(i: number, side: number, lat: number): number
  _buildBaseField(): void
  _inStructure(x: number, z: number): boolean
  _sampleField(x: number, z: number): { y: number; d: number }
  _relief(x: number, z: number): number
  terrainHeightAt(x: number, z: number): number
  _carvedHeight(near: EnvironmentCircuitNearest, x: number, z: number): number
  _axis(minV: number, maxV: number): number[]
  _buildTerrain(): THREE.Mesh
  _buildRunOff(): THREE.Mesh
  _buildVerge(): THREE.Mesh
  _buildServiceRoad(): THREE.Mesh
  _buildRunOffPaint(): THREE.Group
  _buildTrackside(): THREE.Group
  _railPosts(list: RailPostPlacement[]): THREE.Group
  _fencePosts(list: TracksidePost[]): THREE.InstancedMesh
  _tecpro(list: TecproPlacement[]): THREE.InstancedMesh
  _buildTyreWalls(): THREE.Group
  _stagedTyres(geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Group
  _standModuleGeometry(): THREE.BufferGeometry
  _standPlacements(): StandPlacement[]
  _buildGrandstands(): THREE.Group
  _buildCrowd(): THREE.Group
  _flagField(
    list: FlagPlacement[],
    w: number,
    h: number,
    ox: number,
    oy: number,
    cells: number,
    oz?: number,
  ): THREE.InstancedMesh
  _person(
    p: THREE.Vector3,
    q: THREE.Quaternion,
    kit: number,
    pose: number,
    yaw?: number,
    scale?: number,
    fill?: number,
  ): void
  _buildPeople(): THREE.Group
  _buildPitLane(): THREE.Group
  _buildGantries(): THREE.Group
  setStartLights(n: number): void
  _buildSignage(): THREE.Group
  _buildMarshalPosts(): THREE.Group
  _buildTowers(): THREE.Group
  _buildTracksideFurniture(): THREE.Group
  _buildGrassTufts(): THREE.Group
  _buildTrees(): THREE.Group
  _buildSpectatorEstate(): THREE.Group
  _buildFarLandscape(): THREE.Group
  _cityGeometry(kind: number): THREE.BufferGeometry
  _facadeTexture(): THREE.CanvasTexture
  _buildDistantBuildings(): THREE.Group
}

export interface Environment extends EnvironmentParts {}

export type { EnvironmentDetail }

Object.assign(
  Environment.prototype,
  terrainPart,
  tracksidePart,
  standsPart,
  pitlanePart,
  signagePart,
  sceneryPart,
)

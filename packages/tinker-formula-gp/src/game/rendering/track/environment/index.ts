/**
 * FORMULA GP — everything around the racing surface.
 *
 * Every trackside object is placed off ONE per-sample corridor description
 * (`_computeCorridor`), low-pass filtered along `s`: runoff, margin, barrier,
 * tail, carve and the barrier type (ARMCO | TECPRO | TYRES | WALL). Every
 * consumer reads the same numbers, which is what keeps them gap-free.
 *
 * Furniture that must FACE the track uses the basis `(-side*tangent, up,
 * -side*right)` — right-handed for both sides; `(tangent, up, -right)` is
 * mirrored and silently corrupts `setFromRotationMatrix`.
 */
import * as THREE from 'three'
import { loadBroadleafTextures } from 'tinker-share/models/environments/tree/broadleafTree'
import { BarrierContacts } from '../../../car/contact'
import type { VehicleGroundSample } from '../../../car/vehicle'
import { makeRng, hashSeed, type Rng } from 'tinker-share/lib/textures/noise'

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
} from './common'
import { terrainPart, type TerrainGrid } from '../parts/terrain'
import { tracksidePart } from '../parts/trackside'
import { standsPart } from '../parts/stands'
import { pitlanePart } from '../parts/pitlane'
import { signagePart } from '../parts/signage'
import { sceneryPart } from '../parts/scenery'
export class Environment {
  circuit: EnvironmentCircuit
  detail: EnvironmentDetail
  group: THREE.Group
  rng: Rng
  grandstands: THREE.Object3D[]
  barriers: THREE.Object3D[]
  readonly barrierContacts = new BarrierContacts()
  animated: { value: number }[]
  crowd?: THREE.InstancedMesh
  readonly gantries: { dispose(): void }[] = []
  setStartLights?: (count: number) => void
  corr!: CorridorData
  trackBox!: Bounds2D
  meanY!: number
  bounds!: Bounds2D
  centre!: THREE.Vector3
  radius!: number
  pitFrom!: number
  pitTo!: number
  _field!: BaseField
  terrain?: TerrainGrid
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

  async build(step: (message: string) => Promise<void>): Promise<THREE.Group> {
    await step('loadingTerrain')
    this._computeBounds()
    this._computeCorridor()
    this._buildBaseField()

    const terrain = this._buildTerrain()
    this.terrain = terrain
    this.group.add(terrain.mesh)
    this.group.add(this._buildRunOff())
    this.group.add(this._buildVerge())
    this.group.add(this._buildServiceRoad())
    this.group.add(this._buildRunOffPaint())
    await step('loadingTrackside')
    this.group.add(this._buildTrackside())
    this.group.add(this._buildTyreWalls())
    this.group.add(this._buildGrandstands())
    this.group.add(this._buildCrowd())
    await step('loadingPitLane')
    this.group.add(this._buildPitLane())
    this.group.add(this._buildGantries())
    this.group.add(this._buildSignage())
    this.group.add(this._buildMarshalPosts())
    this.group.add(this._buildTowers())
    this.group.add(this._buildTracksideFurniture())
    await step('loadingScenery')
    await loadBroadleafTextures('oak', 'ash')
    this.group.add(this._buildDistantBuildings(terrain))
    this.group.add(this._buildSpectatorEstate())
    this.group.add(this._buildGrassTufts())
    this.group.add(this._buildTrees())
    this.group.add(this._buildFarLandscape())
    this.group.add(this._buildPeople())
    return this.group
  }

  dispose(): void {
    for (const gantry of this.gantries) gantry.dispose()
    this.gantries.length = 0
    this.setStartLights = undefined
  }

  update(dt: number): void {
    this._time += dt
    for (const u of this.animated) u.value = this._time
  }
}

interface EnvironmentParts {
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
  _inStructure(x: number, z: number, margin?: number): boolean
  _sampleField(x: number, z: number): { y: number; d: number }
  _relief(x: number, z: number): number
  terrainHeightAt(x: number, z: number): number
  sampleDrivingGround(
    s: number,
    lateral: number,
    out: VehicleGroundSample,
  ): void
  _carvedHeight(near: EnvironmentCircuitNearest, x: number, z: number): number
  _axis(minV: number, maxV: number): number[]
  _buildTerrain(): TerrainGrid
  _buildRunOff(): THREE.Mesh
  _buildVerge(): THREE.Mesh
  _buildServiceRoad(): THREE.Mesh
  _buildRunOffPaint(): THREE.Group
  _buildTrackside(): THREE.Group
  _outerBarrierWidth(i: number, side: number): number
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
  _buildSignage(): THREE.Group
  _buildMarshalPosts(): THREE.Group
  _buildTowers(): THREE.Group
  _buildTracksideFurniture(): THREE.Group
  _buildGrassTufts(): THREE.Group
  _buildTrees(): THREE.Group
  _buildSpectatorEstate(): THREE.Group
  _buildFarLandscape(): THREE.Group
  _buildDistantBuildings(terrain: TerrainGrid): THREE.Group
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

/**
 * Every trackside object is placed from one corridor description along `s`
 * (`_computeCorridor`), low-pass filtered and shared by all consumers so
 * adjacent parts stay gap-free. Facing furniture must use the right-handed
 * basis `(-side*tangent, up, -side*right)`; the mirrored `(tangent, up, -right)`
 * silently corrupts `setFromRotationMatrix`.
 */
import * as THREE from 'three'
import { resolveTrackEnvironment } from '../../circuit/environment'
import { BarrierContacts } from '../contact'
import type { VehicleGroundSample } from '../ground'
import { makeRng, hashSeed, type Rng } from 'tinker-share/lib/textures/noise'

import type {
  BaseField,
  Bounds2D,
  CorridorData,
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
import { surfaceSections } from '../geometry'
import type { InfieldZone } from '../parts/infieldRoads'
import { buildPedestrianCrossing } from '../parts/pedestrianCrossing'
import { addAccessRoads, type ExteriorAccessPlan } from '../parts/accessRoads'
import type { TerrainBuffers } from '../parts/terrainMesh'
import { infieldTest } from './infield'
import { createDensityFields } from './forestField'
import { terrainPart, type TerrainGrid } from '../parts/terrain'
import { tracksidePart } from '../parts/trackside'
import { standsPart } from '../parts/stands'
import { pitlanePart } from '../parts/pitlane'
import { signagePart } from '../parts/signage'
import type { VergeGrass } from '../parts/vergeGrass'
import { sceneryPart } from '../parts/scenery'
export interface PreparedTerrain {
  trackBox: Bounds2D
  bounds: Bounds2D
  centre: { x: number; y: number; z: number }
  radius: number
  elevationRange: number
  corridor: CorridorData
  pitFrom: number
  pitTo: number
  field: BaseField
  buffers: TerrainBuffers
}

interface EnvironmentBuildOptions {
  terrain?: PreparedTerrain
  planExterior?: (env: Environment) => Promise<ExteriorAccessPlan | undefined>
}

export class Environment {
  circuit: EnvironmentCircuit
  readonly landscape: ReturnType<typeof resolveTrackEnvironment>
  detail: EnvironmentDetail
  readonly showFarShrubs: boolean
  readonly showPeople: boolean
  readonly showShortGrass: boolean
  shortGrass?: VergeGrass
  readonly vegetationFraction: number
  group: THREE.Group
  readonly densityFields: ReturnType<typeof createDensityFields>
  grandstands: THREE.Object3D[]
  readonly dryWeatherSpectators = new THREE.Group()
  readonly barrierContacts = new BarrierContacts()
  animated: { value: number }[]
  readonly gantries: { dispose(): void }[] = []
  /** Lamp positions of the floodlight towers, for the rain-time point lights. */
  readonly floodlightSpots: THREE.Vector3[] = []
  floodlightMats?: {
    panel: THREE.MeshStandardMaterial
    halo: THREE.MeshBasicMaterial
  }
  setStartLights?: (count: number) => void
  corr!: CorridorData
  trackBox!: Bounds2D
  bounds!: Bounds2D
  centre!: THREE.Vector3
  radius!: number
  pitFrom!: number
  pitTo!: number
  _field!: BaseField
  terrain?: TerrainGrid
  _surfaceMeshes: THREE.Mesh[]
  _stands?: StandPlacement[]
  readonly infield: ReturnType<typeof infieldTest>
  readonly infieldDevelopment: THREE.Vector3[] = []
  infieldZoneAt?: (x: number, z: number) => InfieldZone | undefined
  readonly exteriorDevelopment: {
    origin: THREE.Vector3
    yaw: THREE.Quaternion
  }[] = []
  elevationRange = 0
  readonly streetFrontages: {
    position: THREE.Vector3
    facing: THREE.Vector3
    mainRoad?: boolean
  }[] = []
  readonly accessBounds: THREE.Box3[] = []
  readonly pedestrianBridgeS: number[] = []
  _people: PersonPlacement[]
  _time: number

  constructor(circuit: EnvironmentCircuit, o: EnvironmentOptions = {}) {
    this.circuit = circuit
    this.infield = infieldTest(circuit)
    this.landscape = resolveTrackEnvironment(circuit.track)
    this.detail = o.detail ?? circuit.detail ?? 'high'
    this.showFarShrubs = o.showFarShrubs ?? true
    this.showPeople = o.showPeople ?? true
    this.showShortGrass = o.showShortGrass ?? false
    this.vegetationFraction = o.vegetationFraction ?? 1
    this.group = new THREE.Group()
    this.group.name = 'Environment'
    this.dryWeatherSpectators.name = 'DryWeatherSpectators'
    this.group.add(this.dryWeatherSpectators)
    this.densityFields = createDensityFields(hashSeed(circuit.id))
    this.grandstands = []
    this.animated = []
    this._people = []
    this._surfaceMeshes = []
    this._time = 0
  }

  seedFor(module: string): number {
    return hashSeed(`${this.circuit.id}/${module}`)
  }

  rngFor(module: string): Rng {
    return makeRng(this.seedFor(module))
  }

  prepareTerrain(): PreparedTerrain {
    this._computeBounds()
    this._computeCorridor()
    const baseFieldStart = performance.now()
    this._buildBaseField()
    performance.measure('track:terrain:base-field', { start: baseFieldStart })
    return {
      trackBox: this.trackBox,
      bounds: this.bounds,
      centre: this.centre,
      radius: this.radius,
      elevationRange: this.elevationRange,
      corridor: this.corr,
      pitFrom: this.pitFrom,
      pitTo: this.pitTo,
      field: this._field,
      buffers: this._prepareTerrainMesh(),
    }
  }

  async build(
    step: (message: string) => Promise<void>,
    options: EnvironmentBuildOptions = {},
  ): Promise<THREE.Group> {
    await step('loadingTerrain')
    const terrainStart = performance.now()
    let buffers: TerrainBuffers
    if (options.terrain) {
      const prepared = options.terrain
      this.trackBox = prepared.trackBox
      this.bounds = prepared.bounds
      this.centre = new THREE.Vector3().copy(prepared.centre)
      this.radius = prepared.radius
      this.elevationRange = prepared.elevationRange
      this.corr = prepared.corridor
      this.pitFrom = prepared.pitFrom
      this.pitTo = prepared.pitTo
      this._field = prepared.field
      // Foundations and vegetation edit positions and colors in-place.
      const data = prepared.buffers
      buffers = { ...data, pos: data.pos.slice(), col: data.col.slice() }
    } else {
      buffers = this.prepareTerrain().buffers
    }
    const terrain = this._buildTerrain(buffers)
    performance.measure('track:terrain', { start: terrainStart })
    this.terrain = terrain
    this.group.add(terrain.mesh)
    this.group.add(terrain.surround)
    // Reserve bridge approaches before placing stands, gantries or roadside props.
    this.group.add(buildPedestrianCrossing(this))
    const runoff = this._buildRunOff()
    this.group.add(runoff)
    const { mesh: verge, finish: finishVerge } = this._buildVerge()
    const serviceRoad = this._buildServiceRoad(runoff.material)
    this._surfaceMeshes = [verge, serviceRoad].flatMap(surfaceSections)
    this.group.add(verge)
    this.group.add(serviceRoad)
    this.group.add(this._buildRunOffPaint())
    await step('loadingTrackside')
    this.group.add(this._buildTrackside())
    this.group.add(this._buildTyreWalls())
    this.group.add(this._buildGrandstands())
    if (this.showPeople) this.group.add(this._buildCrowd())
    await step('loadingPitLane')
    this.group.add(this._buildPitLane())
    this.group.add(this._buildGantries())
    this.group.add(this._buildSignage())
    this.group.add(this._buildMarshalPosts())
    this.group.add(this._buildTowers())
    this.group.add(this._buildLandmarks())
    if (options.planExterior) {
      const plan = await options.planExterior(this)
      addAccessRoads(this, { plan })
    } else {
      addAccessRoads(this)
    }
    this.group.add(this._buildTracksideFurniture())
    await step('loadingScenery')
    this.group.add(this._buildDistantBuildings(terrain))
    this.group.add(this._buildTrees())
    finishVerge(terrain)
    this.group.add(this._buildFarLandscape())
    if (this.showPeople) this.group.add(this._buildPeople())
    return this.group
  }

  dispose(): void {
    for (const gantry of this.gantries) gantry.dispose()
    this.gantries.length = 0
    this.shortGrass?.dispose()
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
  _apron(ck: number): number
  _edgeY(sm: EnvironmentCircuitSample, lat: number): number
  _vergeY(i: number, side: number, lat: number, dropT?: number): number
  _buildBaseField(): void
  _inStructure(x: number, z: number, margin?: number): boolean
  _sampleField(x: number, z: number): { y: number; d: number }
  _relief(x: number, z: number): number
  _analyticHeight(
    f: { y: number; d: number },
    x: number,
    z: number,
    nearest?: EnvironmentCircuitNearest,
  ): number
  terrainHeightAt(x: number, z: number): number
  surfaceHeightAt(x: number, z: number, refY?: number): number
  terrainSlopeAt(x: number, z: number, span?: number): number
  isSiteClear(x: number, z: number, margin: number, maxSlope?: number): boolean
  sampleDrivingGround(
    s: number,
    lateral: number,
    out: VehicleGroundSample,
  ): void
  _axis(
    minV: number,
    maxV: number,
    trackMin: number,
    trackMax: number,
  ): number[]
  _prepareTerrainMesh(): TerrainBuffers
  _buildTerrain(buffers: TerrainBuffers): TerrainGrid
  _buildRunOff(): THREE.Mesh
  _buildVerge(): { mesh: THREE.Mesh; finish(terrain: TerrainGrid): void }
  _buildServiceRoad(material: THREE.Mesh['material']): THREE.Mesh
  _buildRunOffPaint(): THREE.Group
  _buildTrackside(): THREE.Group
  barrierLimit(s: number, side: number): number
  _outerBarrierWidth(i: number, side: number): number
  _railPosts(list: RailPostPlacement[]): THREE.Group
  _fencePosts(list: TracksidePost[]): THREE.InstancedMesh
  _tecpro(list: TecproPlacement[]): THREE.InstancedMesh
  _buildTyreWalls(): THREE.Group
  _stagedTyres(): THREE.Group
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
    style?: number,
    dryOnly?: boolean,
  ): void
  _buildPeople(): THREE.Group
  _buildPitLane(): THREE.Group
  _buildGantries(): THREE.Group
  _buildSignage(): THREE.Group
  _buildMarshalPosts(): THREE.Group
  _buildTowers(): THREE.Group
  _buildLandmarks(): THREE.Group
  _buildTracksideFurniture(): THREE.Group
  _buildTrees(): THREE.Group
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

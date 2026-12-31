import * as T from 'three'
import type { MeshStandardNodeMaterial, WebGPURenderer } from 'three/webgpu'
import { shaders } from '../shaders/catalog'
import type { ShaderPreviewRenderer } from '../shaders/types'
import type { ModelInstance, ModelParameters } from '../models/types'
import type { Model, ModelOptions } from './models'
import { makeRng } from '../lib/textures/noise'
import { isNodeRenderer, type PreviewRenderer } from './renderer'
import {
  sample,
  uniform,
  white,
  type ShaderPreviewModule,
} from './shaderHelpers'

const previewFiles = import.meta.glob<ShaderPreviewModule>(
  '../shaders/*/*.preview.ts',
)
const previewLoaders = new Map(
  Object.entries(previewFiles).map(([path, load]) => {
    const file = path.split('/').pop()!.replace(/\.preview\.ts$/, '')
    const id = file.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
    return [id, load]
  }),
)

export interface Preview extends ModelInstance {
  bounds?: T.Box3
  parameters?: ModelParameters
  /** Which renderer draws it; materials in `root` decide when it is absent. */
  needs?: 'node' | 'webgl'
  applyParameters?(options: ModelOptions): void
  prepare?(renderer: PreviewRenderer): void
  render?(renderer: PreviewRenderer, draw: () => void): void
}

type Entry = (typeof shaders)[number]
const vectors = (count: number) =>
  Array.from({ length: count }, () => new T.Vector4(0, 0, 0, 0))
const horizontal = (size: number, segments = 1) =>
  new T.PlaneGeometry(size, size, segments, segments).rotateX(-Math.PI / 2)

const nodeStudio = new WeakMap<WebGPURenderer, T.RenderTarget>()

export async function studioForNode(
  material: T.MeshStandardMaterial | MeshStandardNodeMaterial,
  preview: Preview,
) {
  const { PMREMGenerator } = await import('three/webgpu')
  const { RoomEnvironment } =
    await import('three/addons/environments/RoomEnvironment.js')
  return {
    ...preview,
    prepare(renderer: PreviewRenderer) {
      if (!isNodeRenderer(renderer)) return
      let target = nodeStudio.get(renderer)
      if (!target) {
        const room = new RoomEnvironment()
        const generator = new PMREMGenerator(renderer)
        try {
          target = generator.fromScene(room)
          nodeStudio.set(renderer, target)
        } finally {
          room.dispose()
          generator.dispose()
        }
      }
      if (material.envMap === target.texture) return
      material.envMap = target.texture
      material.needsUpdate = true
    },
  }
}

async function graded(): Promise<Preview> {
  const { reefGarden } = await import('../models/environments/reef')
  const { MeshStandardNodeMaterial, RenderPipeline } =
    await import('three/webgpu')
  const { positionLocal, reference, texture, uv, vec3 } =
    await import('three/tsl')
  const { grade } = await import('../shaders/postprocessing/grade.tsl')
  const reef = reefGarden.create({
    createSeaweed(parameters, current) {
      const material = new MeshStandardNodeMaterial(parameters)
      const time = reference('value', 'float', current)
      const height = uv().y
      const { x, y } = positionLocal
      const swayX = time
        .add(x.mul(1.4), height.mul(2))
        .sin()
        .mul(0.26)
        .add(time.mul(0.61).add(y).sin().mul(0.12))
        .mul(height.pow2())
      const swayZ = time.mul(0.79).add(x.mul(2)).sin().mul(height, 0.18)
      material.positionNode = positionLocal.add(vec3(swayX, 0, swayZ))
      return material
    },
  })
  const target = new T.RenderTarget(1, 1, { type: T.HalfFloatType })
  const viewport = new T.Vector4()
  let pipeline: InstanceType<typeof RenderPipeline> | undefined
  return {
    ...reef,
    needs: 'node',
    render(renderer, draw) {
      if (!isNodeRenderer(renderer)) return
      pipeline ??= new RenderPipeline(
        renderer,
        grade.createNode(texture(target.texture)),
      )
      renderer.getViewport(viewport)
      const ratio = renderer.getPixelRatio()
      target.setSize(
        Math.max(1, Math.round(viewport.z * ratio)),
        Math.max(1, Math.round(viewport.w * ratio)),
      )
      const previous = renderer.getRenderTarget()
      renderer.setRenderTarget(target)
      try {
        draw()
      } finally {
        renderer.setRenderTarget(previous)
      }
      pipeline.render()
    },
    dispose() {
      reef.dispose()
      target.dispose()
      pipeline?.dispose()
    },
  }
}

async function canopy() {
  const { leaf } = await import('../textures/masks/leaf')
  const alphaMap = leaf.create()
  const parameters = { alphaMap, alphaTest: 0.5, side: T.DoubleSide }
  const uTime = uniform(0)
  const uniforms = {
    uTime,
    uLightDirection: uniform(new T.Vector3(-1, 1, 1).normalize()),
    uLitColor: uniform(new T.Color(0x74bc30)),
    uShadowColor: uniform(new T.Color(0x082f22)),
    uHighlightColor: uniform(new T.Color(0xd4ec58)),
    uLeafSparse: uniform(0),
  }
  const { createCanopyMaterial } =
    await import('../shaders/surfaces/canopy.tsl')
  const mat = createCanopyMaterial(parameters, uniforms, 0)
  const random = makeRng(24)
  const positions: number[] = []
  const uv: number[] = []
  const card = new T.PlaneGeometry(0.36, 0.36).toNonIndexed()
  const point = new T.Vector3()
  const matrix = new T.Matrix4()
  for (let i = 0; i < 620; i++) {
    const center = new T.Vector3().setFromSphericalCoords(
      Math.cbrt(random()),
      Math.acos(random() * 2 - 1),
      random() * Math.PI * 2,
    )
    center.y *= 0.78
    matrix
      .makeRotationFromEuler(
        new T.Euler(random() * Math.PI, random() * Math.PI, random() * Math.PI),
      )
      .setPosition(center)
    for (let j = 0; j < 6; j++) {
      point
        .fromBufferAttribute(card.attributes.position, j)
        .applyMatrix4(matrix)
      positions.push(point.x, point.y, point.z)
      uv.push(card.attributes.uv.getX(j), card.attributes.uv.getY(j))
    }
  }
  card.dispose()
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.computeVertexNormals()
  return sample(
    new T.Mesh(geometry, mat),
    () => leaf.dispose(alphaMap),
    (t) => (uTime.value = t),
  )
}

async function surface(
  id: string,
  environment: () => T.Texture,
  node = false,
) {
  if (id === 'break-tiling' || id === 'turf-grade') {
    const { turf } = await import('../textures/terrain/turf')
    const map = turf.create().map.clone()
    map.repeat.set(12, 12)
    if (node) {
      const { MeshStandardNodeMaterial } = await import('three/webgpu')
      const mat = new MeshStandardNodeMaterial({ map })
      if (id === 'break-tiling') {
        const { applyBreakTiling } =
          await import('../shaders/surfaces/breakTiling.tsl')
        applyBreakTiling(mat)
      } else {
        const { applyTurfGrade } =
          await import('../shaders/surfaces/turfGrade.tsl')
        applyTurfGrade(mat, { stripeMetres: 3 })
      }
      return studioForNode(
        mat,
        sample(new T.Mesh(horizontal(12), mat), () => map.dispose()),
      )
    }
    const mat = new T.MeshStandardMaterial({ map, envMap: environment() })
    if (id === 'break-tiling') {
      const { breakTiling } = await import('../shaders/surfaces/breakTiling')
      breakTiling.apply(mat)
    } else {
      const { turfGrade } = await import('../shaders/surfaces/turfGrade')
      turfGrade.apply(mat, { stripeMetres: 3 })
    }
    return sample(new T.Mesh(horizontal(12), mat), () => map.dispose())
  }
  if (id === 'tyre-deformation') {
    const tyre = new T.Mesh(
      new T.TorusGeometry(0.74, 0.26, 48, 128).rotateY(Math.PI / 2),
    )
    let load: {
      uSquash: { value: number }
      uBulge: { value: number }
      uSpin: { value: number }
    }
    let nodeMat: MeshStandardNodeMaterial | undefined
    if (node) {
      const { MeshStandardNodeMaterial } = await import('three/webgpu')
      const { applyTyreDeformation } =
        await import('../shaders/deformation/tyreDeformation.tsl')
      nodeMat = new MeshStandardNodeMaterial({
        color: 0x464950,
        roughness: 0.62,
      })
      tyre.material = nodeMat
      load = applyTyreDeformation(nodeMat, { radius: 1, halfWidth: 0.26 })
    } else {
      const { tyreDeformation } =
        await import('../shaders/deformation/tyreDeformation')
      const mat = new T.MeshStandardMaterial({
        color: 0x464950,
        roughness: 0.62,
        envMap: environment(),
      })
      tyre.material = mat
      load = tyreDeformation.apply(mat, { radius: 1, halfWidth: 0.26 })
    }
    const root = new T.Group()
    root.rotation.y = -Math.PI / 3
    root.add(tyre)
    const preview = sample(root, undefined, (t) => {
      const compression = 0.08 + 0.07 * Math.sin(2 * t)
      load.uSquash.value = compression
      load.uBulge.value = compression * 1.8
      tyre.rotation.x = load.uSpin.value = t
      tyre.position.y = -compression
    })
    return nodeMat ? studioForNode(nodeMat, preview) : preview
  }
  if (id === 'ground-probe') {
    if (node) {
      const { MeshPhysicalNodeMaterial } = await import('three/webgpu')
      const { applyGroundProbe } =
        await import('../shaders/lighting/groundProbe.tsl')
      const mat = new MeshPhysicalNodeMaterial({
        color: 0xb02a14,
        metalness: 0.55,
        roughness: 0.21,
        clearcoat: 1,
      })
      applyGroundProbe(
        mat,
        new T.Vector3(0.6, 0.75, 0.12),
        uniform(new T.Vector4(0.13, 0.124, 0.118, 0.4)),
        uniform(new T.Vector3(0.45, 1.6, 0.9)),
      )
      return studioForNode(
        mat,
        sample(new T.Mesh(new T.SphereGeometry(1, 96, 64), mat)),
      )
    }
    const { groundProbe } = await import('../shaders/lighting/groundProbe')
    const mat = new T.MeshPhysicalMaterial({
      color: 0xb02a14,
      metalness: 0.55,
      roughness: 0.21,
      clearcoat: 1,
      envMap: environment(),
    })
    groundProbe.apply(
      mat,
      new T.Vector3(0.6, 0.75, 0.12),
      uniform(new T.Vector4(0.13, 0.124, 0.118, 0.4)),
      uniform(new T.Vector3(0.45, 1.6, 0.9)),
    )
    return sample(new T.Mesh(new T.SphereGeometry(1, 96, 64), mat))
  }
  if (id === 'slab') {
    const { slab: slabTexture } = await import('../textures/materials/slab')
    const maps = slabTexture.create({ size: 256 })
    for (const map of Object.values(maps)) map.repeat.set(4, 4)
    const parameters = {
      ...maps,
      envMapIntensity: 0.5,
    }
    const { createSlabMaterial } = await import('../shaders/surfaces/slab.tsl')
    const mat = createSlabMaterial(parameters)
    const preview = sample(new T.Mesh(horizontal(4), mat), () =>
      slabTexture.dispose(maps),
    )
    return studioForNode(mat, preview)
  }
  if (id === 'wood-tone') {
    const { woodGolden } = await import('../textures/materials/woodGolden')
    const maps = woodGolden.create({ repeat: 2 })
    if (node) {
      const { MeshStandardNodeMaterial } = await import('three/webgpu')
      const { applyWoodTone } = await import('../shaders/surfaces/woodTone.tsl')
      const mat = new MeshStandardNodeMaterial({
        map: maps.map,
        normalMap: maps.normalMap,
        envMapIntensity: 0.5,
      })
      applyWoodTone(mat)
      return studioForNode(
        mat,
        sample(new T.Mesh(horizontal(4), mat), () => woodGolden.dispose(maps)),
      )
    }
    const { woodTone } = await import('../shaders/surfaces/woodTone')
    const mat = new T.MeshStandardMaterial({
      map: maps.map,
      normalMap: maps.normalMap,
      envMap: environment(),
      envMapIntensity: 0.5,
    })
    woodTone.apply(mat)
    return sample(new T.Mesh(horizontal(4), mat), () =>
      woodGolden.dispose(maps),
    )
  }
  if (id !== 'snow' && id !== 'wet-concrete')
    throw new Error('Missing preview for ' + id)
  const mask = white()
  const uTime = uniform(0)
  const uMaskScale = uniform(1 / 4)
  if (id === 'snow') {
    const { createSnowMaterial, MAX_SNOW_RUTS } =
      await import('../shaders/surfaces/snow.tsl')
    const { rock } = await import('../textures/terrain/rock')
    const maps = rock.create()
    const pixels = maps.map.image.data!
    for (let i = 0; i < pixels.length; i += 4) {
      const l = 170 + pixels[i] * 0.45
      pixels[i] = Math.min(l, 245)
      pixels[i + 1] = Math.min(l + 5, 250)
      pixels[i + 2] = Math.min(l + 12, 255)
    }
    const parameters = {
      ...maps,
      normalScale: new T.Vector2(2, 2),
      envMapIntensity: 0.34,
    }
    const marks = vectors(MAX_SNOW_RUTS)
    const directions = vectors(MAX_SNOW_RUTS)
    const uniforms = {
      uSnowMask: uniform(mask),
      uMaskScale,
      uSnowUvScale: uniform(0.45),
      uSnowDisplace: uniform(0.24),
    }
    const ruts = {
      uTime,
      uSnowRuts: uniform(marks),
      uSnowRutDir: uniform(directions),
      uSnowRutLife: uniform(3),
    }
    const mat = createSnowMaterial(parameters, uniforms, ruts)
    const preview = sample(
      new T.Mesh(horizontal(4, 112), mat),
      () => {
        mask.dispose()
        rock.dispose(maps)
      },
      (t) => {
        uTime.value = t
        marks.forEach((mark, i) => {
          const z = ((t + 2 + Math.floor(i / 2) * 0.16) % 3.84) - 1.92
          mark.set(
            Math.sin(z * 1.5) * 0.45 + (i % 2 ? 0.36 : -0.36),
            z,
            t - Math.floor(i / 2) * 0.065,
            1,
          )
          directions[i]
            .set(0.675 * Math.cos(z * 1.5), 1, 0, 0)
            .normalize()
            .setW(1.45)
        })
      },
    )
    return studioForNode(mat, preview)
  }
  const { createWetConcreteMaterial, MAX_TANK_RIPPLES, MAX_TRACK_MARKS } =
    await import('../shaders/surfaces/wetConcrete.tsl')
  const { pouredConcrete } =
    await import('../textures/materials/pouredConcrete')
  const { wetness } = await import('../textures/masks/wetness')
  const maps = pouredConcrete.create({ size: 256 })
  const wet = wetness.create({ size: 256, seed: 8 })
  const parameters = {
    ...maps,
    envMapIntensity: 0.85,
  }
  const ripples = vectors(MAX_TANK_RIPPLES)
  const uniforms = {
    uTime,
    uMaskScale,
    uWetG: uniform(1),
    uMask: uniform(wet.texture),
    uRiverMask: uniform(mask),
    uRiverCut: uniform(0),
    uSnowMask: uniform(null),
    uSnowCover: uniform(0),
    uRipples: uniform(ripples),
    uTrackMarks: uniform(vectors(MAX_TRACK_MARKS)),
    uTrackMarkDir: uniform(vectors(MAX_TRACK_MARKS)),
  }
  const mat = createWetConcreteMaterial(parameters, uniforms)
  const basins: number[] = []
  for (let i = 0; i < wet.data.length; i += 4)
    if (wet.data[i] < 55) basins.push(i / 4)
  const random = makeRng(8)
  for (const ripple of ripples) {
    if (!basins.length) break
    const i = random.pick(basins)
    const scale = 4 / wet.size
    ripple.set(
      (i % wet.size) * scale - 2,
      Math.floor(i / wet.size) * scale - 2,
      0,
      1,
    )
  }
  const preview = sample(
    new T.Mesh(horizontal(4), mat),
    () => {
      mask.dispose()
      wetness.dispose(wet)
      pouredConcrete.dispose(maps)
    },
    (t) => {
      uTime.value = t
      ripples.forEach((r, i) => (r.z = t - ((t + i * 0.23) % 1.35)))
    },
  )
  return studioForNode(mat, preview)
}

async function explosion() {
  const uniforms = {
    uSunV: uniform(new T.Vector3(-0.5, 1, 0.5).normalize()),
    uTime: uniform(0),
  }
  const { createExplosionMaterial } =
    await import('../shaders/effects/explosion.tsl')
  const mat = createExplosionMaterial(uniforms)
  const { uTime } = uniforms
  const count = 96
  const geo = new T.InstancedBufferGeometry()
  const plane = new T.PlaneGeometry()
  geo.setIndex(plane.index)
  geo.setAttribute('position', plane.attributes.position)
  geo.setAttribute('uv', plane.attributes.uv)
  geo.instanceCount = count
  // The vertex shader positions the sprites, so the base quad can't supply bounds.
  geo.boundingBox = new T.Box3(
    new T.Vector3(-2, -2, -2),
    new T.Vector3(2, 2, 2),
  )
  geo.boundingSphere = geo.boundingBox.getBoundingSphere(new T.Sphere())
  function attribute(name: string, n: number) {
    const a = new T.InstancedBufferAttribute(new Float32Array(n * count), n)
    geo.setAttribute(name, a)
    return a
  }
  const pos = attribute('iPos', 3),
    size = attribute('iSize', 1),
    rot = attribute('iRot', 1),
    col = attribute('iCol', 4),
    misc = attribute('iMisc', 4)
  const random = makeRng(99)
  const particles = Array.from({ length: count }, () => ({
    dir: new T.Vector3().setFromSphericalCoords(
      random.range(0.2, 1.4),
      Math.acos(random() * 2 - 1),
      random() * Math.PI * 2,
    ),
    seed: random(),
  }))
  return sample(
    new T.Mesh(geo, mat),
    () => plane.dispose(),
    (t) => {
      uTime.value = t
      const elapsed = (t + 0.39) % 2.5
      particles.forEach(({ dir, seed }, i) => {
        const smoke = i < 38,
          spark = i >= 68
        const age = Math.max(0, elapsed - seed * 0.16)
        const distance = (1 - Math.exp(-age * 3)) * (spark ? 1.65 : 1)
        const rise = smoke ? age * 0.63 : spark ? -age * age * 0.83 : age * 0.23
        pos.setXYZ(
          i,
          dir.x * distance,
          dir.y * distance + rise - 0.3,
          dir.z * distance,
        )
        rot.setX(i, seed * 6 + age)
        const life = Math.max(0, 1 - age / (smoke ? 2.3 : spark ? 1.35 : 0.96))
        size.setX(
          i,
          smoke ? 0.5 + age * 0.7 : spark ? life * 0.18 : life * (1.2 + seed),
        )
        misc.setXYZW(i, smoke ? 0 : spark ? 2 : 1, age, seed, 0)
        if (smoke) col.setXYZW(i, 0.36, 0.33, 0.31, life * 0.78)
        else col.setXYZW(i, 1, 0.12 + 0.56 * life * seed, 0.02, life)
      })
      for (const a of [pos, size, rot, col, misc]) a.needsUpdate = true
    },
  )
}

async function cards(id: string, mat?: T.ShaderMaterial, node = false) {
  const people = id === 'spectators'
  const flag = id === 'waving-flag'
  const atlas = people ? await import('../textures/sprites/crowd') : undefined
  const count = atlas ? Math.min(atlas.CROWD_COLS, 6) : 1
  const geo = new T.PlaneGeometry(flag ? 2 : 1, 1, 32, 8)
  const placeholder: T.Material = mat ?? new T.MeshBasicMaterial()
  const mesh = new T.InstancedMesh<T.BufferGeometry, T.Material>(
    geo,
    placeholder,
    count,
  )
  const phases = [],
    cells = [],
    tints = []
  for (let i = 0; i < count; i++) {
    mesh.setMatrixAt(
      i,
      new T.Matrix4().makeTranslation(i - (count - 1) / 2, 0, 0),
    )
    phases.push(i / count)
    tints.push(1, 1, 1)
    if (atlas) cells.push(i / atlas.CROWD_COLS, 0)
    else cells.push(0)
  }
  geo.setAttribute(
    'aPhase',
    new T.InstancedBufferAttribute(new Float32Array(phases), 1),
  )
  geo.setAttribute(
    'aTint',
    new T.InstancedBufferAttribute(new Float32Array(tints), 3),
  )
  geo.setAttribute(
    'aCell',
    new T.InstancedBufferAttribute(new Float32Array(cells), people ? 2 : 1),
  )
  geo.setAttribute(
    'aWin',
    new T.InstancedBufferAttribute(new Float32Array([0, 1]), 2),
  )
  const map = atlas ? atlas.crowd.create() : white()
  const uTime = uniform(0)
  const uniforms = {
    uTime,
    uMap: uniform(map),
    uWidth: uniform(2),
    uLight: uniform(new T.Color(flag ? 0xffbf22 : 0xffffff)),
    uFade: uniform(new T.Vector2(26, 52)),
    uTurf: uniform(new T.Color(0x708940)),
    uTurfDry: uniform(new T.Color(0xb4b056)),
  }
  if (node) {
    placeholder.dispose()
    if (people) {
      const { createSpectatorsMaterial } =
        await import('../shaders/environment/spectators.tsl')
      mesh.material = createSpectatorsMaterial(uniforms, mesh.instanceMatrix)
    } else {
      const { createWavingFlagMaterial } =
        await import('../shaders/environment/wavingFlag.tsl')
      mesh.material = createWavingFlagMaterial(uniforms, mesh.instanceMatrix)
    }
  } else if (mat) {
    mat.uniforms = uniforms
  }
  return {
    ...sample(
      mesh,
      () => {
        mesh.dispose()
        if (!people) map.dispose()
      },
      (t) => (uTime.value = t),
    ),
    needs: node ? ('node' as const) : ('webgl' as const),
  }
}

async function program(entry: Entry, node = false) {
  if (entry.id === 'volumetric-clouds') {
    const { Sky } = await import('../lib/rendering/atmosphericSky')
    const { createCloudField } =
      await import('../shaders/environment/cloudField')
    let seed = 8207
    let hour = 15.2
    const sky = new Sky({
      cloudSeed: seed,
      timeOfDay: hour,
      northOffset: 118,
      cloudCoverage: 0.46,
      cloudThickness: 2350,
      cloudGain: 0.36,
      cloudContrast: 2.6,
      cirrusAmount: 0.24,
      cirrusOpacity: 0.26,
    })
    let mat: T.Material
    if (node) {
      const { createVolumetricCloudsMaterial } =
        await import('../shaders/environment/volumetricClouds.tsl')
      mat = createVolumetricCloudsMaterial(sky.uniforms)
      mat.side = T.FrontSide
    } else {
      const shader = await entry.load()
      if (shader.type !== 'shader' || 'createMaterial' in shader)
        throw new Error('Expected a GLSL shader program')
      const { detailedSkyDefines } =
        await import('../shaders/environment/atmosphericSky')
      const sMat = new T.ShaderMaterial({
        vertexShader: shader.vertexShader,
        fragmentShader: shader.fragmentShader,
        transparent: true,
        depthWrite: false,
        side: T.FrontSide,
        uniforms: sky.uniforms,
        defines: { ...detailedSkyDefines },
      })
      mat = sMat
    }
    const u = sky.uniforms
    const parameters: ModelParameters = {
      seed: { label: 'Seed', initial: seed, min: 0, max: 9999, step: 1 },
      hour: {
        label: 'Time of day',
        initial: hour,
        min: 5.5,
        max: 18.5,
        step: 0.1,
      },
    }
    const bindings = new Map<string, { value: number }>()
    function slider(
      key: string,
      label: string,
      field: { value: number },
      min: number,
      max: number,
      step: number,
    ) {
      parameters[key] = { label, initial: field.value, min, max, step }
      bindings.set(key, field)
    }
    slider('coverage', 'Coverage', u.uCloudCoverage, 0, 1, 0.01)
    slider('density', 'Density', u.uCloudDensity, 0, 2, 0.05)
    slider('base', 'Base (m)', u.uCloudBase, 500, 4000, 50)
    slider('thickness', 'Depth (m)', u.uCloudThickness, 300, 4000, 50)
    slider('scale', 'Noise scale', u.uCloudScale, 0.3, 2.5, 0.05)
    slider('erosion', 'Erosion', u.uCloudErosion, 0, 2, 0.05)
    slider('gain', 'Sunlight', u.uCloudGain, 0, 1, 0.01)
    slider('contrast', 'Contrast', u.uCloudContrast, 0.5, 5, 0.1)
    slider('cirrus', 'Cirrus', u.uCirrusAmount, 0, 1, 0.01)
    slider('opacity', 'Cirrus opacity', u.uCirrusOpacity, 0, 1, 0.01)
    function applyParameters(values: ModelOptions) {
      if (seed !== Number(values.seed)) {
        seed = Number(values.seed)
        const field = createCloudField(seed)
        u.uCloudWeather.value.dispose()
        u.uCloudNoise.value.dispose()
        u.uCloudWeather.value = field.weather
        u.uCloudNoise.value = field.noise
      }
      if (hour !== Number(values.hour)) {
        hour = Number(values.hour)
        sky.setTimeOfDay(hour)
      }
      for (const [key, field] of bindings) field.value = Number(values[key])
    }
    let previousTime = 0
    const preview = sample(
      new T.Mesh(new T.PlaneGeometry(3.4, 1.7), mat),
      () => sky.dispose(),
      (t) => {
        sky.update(t - previousTime)
        previousTime = t
      },
    )
    return {
      ...preview,
      needs: node ? ('node' as const) : ('webgl' as const),
      parameters,
      applyParameters,
    }
  }
  if (['spectators', 'waving-flag'].includes(entry.id)) {
    if (node) return cards(entry.id, undefined, true)
    const shader = await entry.load()
    if (shader.type !== 'shader' || 'createMaterial' in shader)
      throw new Error('Expected a GLSL shader program')
    const mat = new T.ShaderMaterial({
      vertexShader: shader.vertexShader,
      fragmentShader: shader.fragmentShader,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
    })
    return cards(entry.id, mat, false)
  }
  throw new Error('Missing preview for ' + entry.id)
}

async function environmentProgram(id: string) {
  const uSunDir = uniform(new T.Vector3(-0.35, 0.65, 0.75).normalize())
  if (id === 'sky') {
    const uniforms = {
      uSunDir,
      uZenith: uniform(new T.Color(0x5289d6)),
      uHorizon: uniform(new T.Color(0xc8d6e6)),
      uGround: uniform(new T.Color(0x8a93a0)),
      uSunColor: uniform(new T.Color(0xffe8c8)),
    }
    const { createSkyMaterial } = await import('../shaders/environment/sky.tsl')
    const mat = createSkyMaterial(uniforms)
    mat.side = T.FrontSide
    return sample(
      new T.Mesh(new T.SphereGeometry(1, 96, 64), mat),
      undefined,
      (t) =>
        uSunDir.value
          .set(Math.sin(t * 0.45 - 0.35), 0.37, Math.cos(t * 0.45 - 0.35))
          .normalize(),
    )
  }
  uSunDir.value.set(-0.48, 0.86, -0.25).normalize()
  const uTime = uniform(0)
  if (id === 'sea') {
    const { createSeaMaps } = await import('../textures/water/seaMaps')
    const seaMaps = createSeaMaps(
      import('../textures/water/seaDetail').then(({ seaDetail }) =>
        seaDetail.create(),
      ),
    )
    const size = 28
    // Keep the entire sample offshore, including the centre of the plane.
    const sand = white()
    const uniforms = {
      ...seaMaps.uniforms,
      uTime,
      uSunDir,
      uQuayHalf: uniform(0),
      uCornerR: uniform(0),
      uShore: uniform(-size),
      uSeaSize: uniform(size),
      uBeachSnow: uniform(0),
      uSandMap: uniform(sand),
      uSandRepeat: uniform(new T.Vector2()),
    }
    const { createSeaMaterial } = await import('../shaders/water/sea.tsl')
    const mat = createSeaMaterial(uniforms)
    return sample(
      new T.Mesh(horizontal(size, 144), mat),
      () => {
        seaMaps.dispose()
        sand.dispose()
      },
      (t) => (uTime.value = t),
    )
  }

  const size = 5
  const uEye = uniform(new T.Vector3())
  const { rock } = await import('../textures/terrain/rock')
  const maps = rock.create({ size: 128 })
  const mask = white()
  const uniforms = {
    uTime,
    uSunDir,
    uEye,
    uRiverCut: uniform(1),
    uRiverMask: uniform(mask),
    uMaskScale: uniform(1 / size),
  }
  const { createRiverMaterial } = await import('../shaders/water/river.tsl')
  const mat = createRiverMaterial(uniforms)
  const water = new T.Mesh(horizontal(size, 144), mat)
  water.onBeforeRender = (_renderer, _scene, camera) =>
    uEye.value.copy(camera.position)
  const bed = new T.Mesh(
    horizontal(size),
    new T.MeshBasicMaterial({
      map: maps.map,
      color: 0x185679,
    }),
  )
  bed.position.y = -0.04
  return sample(
    new T.Group().add(bed, water),
    () => {
      mask.dispose()
      rock.dispose(maps)
    },
    (t) => (uTime.value = t),
  )
}

async function mountainRing(node: boolean): Promise<Preview> {
  const uSunDir = uniform(new T.Vector3(-0.35, 0.65, 0.75).normalize())
  const uniforms = {
    uSunDir,
    uHorizonColor: uniform(new T.Color(0x6e849e)),
    uHazeAmount: uniform(0.42),
    uSeed: uniform(3),
    uElevationScale: uniform(0.24),
    uSnowLineOffset: uniform(0),
    uOvercast: uniform(0),
    // Bake linear radiance, then convert to the display colour space once.
    uLinearOutput: uniform(1),
  }
  async function bakeMaterial() {
    if (!node) {
      const { mountainRing } =
        await import('../shaders/environment/mountainRing')
      return new T.ShaderMaterial({
        uniforms,
        fragmentShader: mountainRing.fragmentShader,
        vertexShader: `
      varying vec3 vDir;
      void main() {
        vec2 uv = position.xy / vec2(3.4, 1.2) + 0.5;
        float az = (uv.x - 0.5) * 0.46;
        float y = mix(-0.02, 0.14, uv.y);
        float r = sqrt(max(0.0, 1.0 - y * y));
        // Keep interpolated azimuth independent of elevation.
        vDir = vec3(sin(az), y / r, -cos(az));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
      })
    }
    const { NodeMaterial } = await import('three/webgpu')
    const {
      cos,
      float,
      max,
      mix,
      positionLocal,
      sin,
      sqrt,
      varying,
      vec2,
      vec3,
    } = await import('three/tsl')
    const { mountainRingColor } =
      await import('../shaders/environment/mountainRing.tsl')
    const direction = () => {
      const uv = positionLocal.xy.div(vec2(3.4, 1.2)).add(0.5)
      const az = uv.x.sub(0.5).mul(0.46)
      const y = mix(-0.02, 0.14, uv.y)
      const r = sqrt(max(0.0, float(1.0).sub(y.mul(y))))
      // Keep interpolated azimuth independent of elevation.
      return vec3(sin(az), y.div(r), cos(az).negate())
    }
    const mat = new NodeMaterial()
    mat.name = 'MountainRingBake'
    mat.fragmentNode = mountainRingColor(varying(direction(), 'vDir'), uniforms)
    return mat
  }
  const mat = await bakeMaterial()
  // The ray directions depend only on plane coordinates, not the orbit camera.
  const target = new T.WebGLRenderTarget(1024, 360, {
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  })
  const camera = new T.OrthographicCamera(-1.7, 1.7, 0.6, -0.6, 0, 2)
  camera.position.z = 1
  const source = new T.Mesh(new T.PlaneGeometry(3.4, 1.2, 32, 4), mat)
  const display = new T.MeshBasicMaterial({
    map: target.texture,
    side: T.DoubleSide,
    toneMapped: false,
  })
  const shown = new T.PlaneGeometry(3.4, 1.2)
  // A WebGPURenderer target keeps the top of the image in row 0 on both
  // backends, so the lookup flips v to keep the baked ring upright.
  if (node) {
    const shownUv = shown.getAttribute('uv')
    for (let i = 0; i < shownUv.count; i++) shownUv.setY(i, 1 - shownUv.getY(i))
  }
  const mountains = new T.Mesh(shown, display)
  let dirty = true
  function prepare(renderer: PreviewRenderer) {
    if (!dirty) return
    const previous = renderer.getRenderTarget()
    const color = renderer.getClearColor(new T.Color())
    const alpha = renderer.getClearAlpha()
    try {
      renderer.setRenderTarget(target)
      renderer.setClearColor(0x709bc7, 1)
      renderer.clear()
      renderer.render(source, camera)
      dirty = false
    } finally {
      renderer.setClearColor(color, alpha)
      if (isNodeRenderer(renderer)) renderer.setRenderTarget(previous)
      else renderer.setRenderTarget(previous as T.WebGLRenderTarget | null)
    }
  }
  const parameters = {
    seed: { label: 'Seed', initial: 3, min: 0, max: 100, step: 1 },
    height: {
      label: 'Height',
      initial: 0.24,
      min: 0.1,
      max: 0.3,
      step: 0.01,
    },
    snow: {
      label: 'Snow line',
      initial: 1.18,
      min: 0.6,
      max: 1.8,
      step: 0.02,
    },
    haze: { label: 'Haze', initial: 0.42, min: 0.02, max: 2, step: 0.02 },
    overcast: { label: 'Overcast', initial: 0, min: 0, max: 1, step: 0.05 },
    azimuth: {
      label: 'Sun azimuth',
      initial: -32,
      min: -180,
      max: 180,
      step: 1,
    },
    altitude: { label: 'Sun height', initial: 32, min: 5, max: 85, step: 1 },
  }
  function applyParameters(values: ModelOptions) {
    dirty = true
    uniforms.uSeed.value = Number(values.seed)
    uniforms.uElevationScale.value = Number(values.height)
    uniforms.uSnowLineOffset.value = Number(values.snow) - 1.18
    uniforms.uHazeAmount.value = Number(values.haze)
    uniforms.uOvercast.value = Number(values.overcast)
    uSunDir.value.setFromSphericalCoords(
      1,
      T.MathUtils.degToRad(90 - Number(values.altitude)),
      T.MathUtils.degToRad(Number(values.azimuth)),
    )
  }
  applyParameters(
    Object.fromEntries(
      Object.entries(parameters).map(([key, field]) => [key, field.initial]),
    ),
  )
  return {
    ...sample(mountains, () => {
      source.geometry.dispose()
      mat.dispose()
      target.dispose()
    }),
    needs: node ? 'node' : 'webgl',
    parameters,
    applyParameters,
    prepare,
  }
}

export type PreviewModel = Omit<Model, 'create'> & {
  loadRenderers?: () => Promise<readonly ShaderPreviewRenderer[]>
  create(
    options?: ModelOptions,
    renderer?: ShaderPreviewRenderer,
  ): Promise<Preview>
}
export function shaderPreviews(environment: () => T.Texture): PreviewModel[] {
  return shaders.map((entry) => {
    const { id, name, category, type, search } = entry
    async function create(
      _options?: ModelOptions,
      renderer: ShaderPreviewRenderer = 'glsl',
    ) {
      const loadPreview = previewLoaders.get(id)
      if (loadPreview)
        return (await loadPreview()).default({ environment, renderer })
      const node = renderer !== 'glsl'
      if (id === 'mountain-ring') return mountainRing(node)
      if (type === 'pass') return graded()
      if (id === 'explosion') return explosion()
      if (id === 'sky' || category === 'water') return environmentProgram(id)
      if (id === 'canopy') return canopy()
      if (category === 'surfaces' || type === 'patch')
        return surface(id, environment, node)
      return program(entry, node)
    }
    const flat =
      id !== 'canopy' && (category === 'water' || category === 'surfaces')
    return {
      id,
      name,
      category: 'Shaders',
      group: category[0].toUpperCase() + category.slice(1),
      search,
      preview:
        id === 'volumetric-clouds' || id === 'mountain-ring'
          ? { elevation: 0 }
          : { elevation: flat ? 0.92 : 0.12 },
      async loadRenderers() {
        return (await entry.load()).previewRenderers ?? ['glsl']
      },
      create,
    }
  })
}

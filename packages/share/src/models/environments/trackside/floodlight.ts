import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import { mapsToMaterial } from '../../../lib/textures/surface'
import { assets } from '../../../lib/models/assets'
import { railMaps } from '../../../lib/models/surfaces'
import { createInstance, defineModel } from '../../defineModel'
import models from './models'

const DEFAULT_HEIGHT = 18.5
const HEAD_TILT = 0.29

/**
 * Tall louvered trackside floodlight tower inspired by f1-rain-race:
 * concrete footing, flanged mast sections, braced crossbar, tilted louver
 * housing, obstruction beacon, and a separate LED array panel.
 */
export function floodlightTowerGeometry(
  height = DEFAULT_HEIGHT,
): THREE.BufferGeometry {
  const k = new Kit(0.35)
  const concrete = 0x8d9297
  const steel = 0xa9b0b6
  const dark = 0x2f363c
  const beaconRed = 0xd92c24
  const poleTop = height - 1.3

  // Concrete base and anchor flange.
  k.box(0.92, 0.85, 0.92, { y: 0.425, colour: concrete })
  k.box(0.56, 0.14, 0.56, { y: 0.92, colour: dark })
  k.box(0.52, 1.3, 0.52, { y: 1.64, colour: steel })

  // Tapered main mast with stiffening flange collars.
  k.cyl(0.18, poleTop - 0.9, 8, {
    r2: 0.24,
    y: 0.9 + (poleTop - 0.9) / 2,
    colour: steel,
  })
  for (const frac of [0.3, 0.54, 0.74]) {
    k.cyl(0.32, 0.16, 8, { y: poleTop * frac, colour: dark })
  }

  // Crossbar and twin diagonal struts supporting the lamp bank.
  k.box(5.52, 0.2, 0.74, { y: poleTop, colour: steel })
  for (const side of [-1, 1]) {
    const start = new THREE.Vector3(0, height - 3.5, 0)
    const end = new THREE.Vector3(side * 1.9, poleTop - 0.04, 0)
    const span = end.clone().sub(start)
    const len = span.length()
    const g = new THREE.CylinderGeometry(0.06, 0.065, len, 6)
    g.applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        span.normalize(),
      ),
    )
    const mid = start.add(end).multiplyScalar(0.5)
    k.add(g, { x: mid.x, y: mid.y, z: mid.z, colour: steel, dispose: true })
  }

  // Tilted louvered housing backing, top visor, and side fins.
  const housingY = height
  const backZ = -0.1
  k.box(5.76, 2.46, 0.36, {
    y: housingY + 0.03,
    z: backZ,
    rx: HEAD_TILT,
    colour: dark,
  })
  k.box(5.84, 0.14, 0.34, {
    y: housingY + 1.24,
    z: 0.18,
    rx: HEAD_TILT,
    colour: steel,
  })
  for (const side of [-1, 1]) {
    k.box(0.14, 2.44, 0.36, {
      x: side * 2.86,
      y: housingY + 0.02,
      z: 0.12,
      rx: HEAD_TILT,
      colour: steel,
    })
  }

  // Aviation obstruction beacon above the housing.
  k.box(0.16, 0.24, 0.16, { y: height + 1.38, z: 0.12, colour: steel })
  k.cyl(0.085, 0.18, 8, { y: height + 1.56, z: 0.12, colour: beaconRed })

  return k.build()
}

export function floodlightPanelGeometry(
  height = DEFAULT_HEIGHT,
): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(5.52, 2.24)
  g.rotateX(HEAD_TILT)
  g.translate(0, height - 0.02, 0.11)
  return g
}

function paintFloodlightTexture(): HTMLCanvasElement {
  const w = 512
  const h = 256
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#181e24'
  ctx.fillRect(0, 0, w, h)

  const cols = 10
  const rows = 4
  const padX = 8
  const padY = 8
  const cellW = (w - padX * 2) / cols
  const cellH = (h - padY * 2) / rows

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = padX + c * cellW + 4
      const y = padY + r * cellH + 4
      const cw = cellW - 8
      const ch = cellH - 8
      ctx.fillStyle = '#2d3740'
      ctx.fillRect(x, y, cw, ch)
      const grad = ctx.createRadialGradient(
        x + cw / 2,
        y + ch / 2,
        2,
        x + cw / 2,
        y + ch / 2,
        Math.max(cw, ch) * 0.56,
      )
      grad.addColorStop(0, '#fffdf5')
      grad.addColorStop(0.65, '#eef6f8')
      grad.addColorStop(1, '#98adb5')
      ctx.fillStyle = grad
      ctx.fillRect(x + 3, y + 3, cw - 6, ch - 6)
      ctx.fillStyle = 'rgba(20,28,34,0.22)'
      for (let i = 0; i < 3; i++) {
        ctx.fillRect(x + 5, y + 10 + i * 14, cw - 10, 1.5)
      }
    }
  }
  return canvas
}

export function floodlightTowerMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    ...mapsToMaterial(railMaps()),
    vertexColors: true,
    color: 0xffffff,
    roughness: 0.72,
    metalness: 0.45,
    envMapIntensity: 0.95,
  })
}

export function floodlightPanelMaterial(): THREE.MeshStandardMaterial {
  const map = assets.get(
    'env/floodlightPanelTex',
    () => {
      const t = new THREE.CanvasTexture(paintFloodlightTexture())
      t.colorSpace = THREE.SRGBColorSpace
      t.anisotropy = 4
      return t
    },
    (t) => t.dispose(),
  )
  const mat = new THREE.MeshStandardMaterial({
    map,
    emissive: new THREE.Color(0xeef6f8),
    emissiveMap: map,
    emissiveIntensity: 0.65,
    roughness: 0.35,
    metalness: 0.1,
    polygonOffset: true,
    polygonOffsetUnits: -1,
  })
  // Derivative-based anti-aliasing and directional louvre falloff inspired by f1-rain-race.
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying float vBeamCos;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `
        #ifdef USE_INSTANCING
          mat4 flBank = modelViewMatrix * instanceMatrix;
        #else
          mat4 flBank = modelViewMatrix;
        #endif
        vBeamCos = dot(normalize(flBank[2].xyz), normalize(-flBank[3].xyz));
        #include <project_vertex>
        `,
      )
    shader.fragmentShader =
      'varying float vBeamCos;\n' +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
        #ifdef USE_MAP
          vec2 flDx = dFdx(vMapUv);
          vec2 flDy = dFdy(vMapUv);
          vec2 flWidth = max(vec2(0.00001), abs(flDx) + abs(flDy));
          vec3 flCell = textureGrad(map, clamp(vMapUv, vec2(0.015), vec2(0.985)), flDx, flDy).rgb;
          float flSmall = smoothstep(0.45, 1.25, max(flWidth.x * 10.0, flWidth.y * 4.0));
          vec3 flSource = mix(flCell, vec3(0.72, 0.78, 0.80), flSmall);
          float flLouvre = smoothstep(0.02, 0.48, vBeamCos);
          diffuseColor.rgb *= flSource * (0.06 + 0.94 * flLouvre);
        #endif
        `,
      )
  }
  mat.customProgramCacheKey = () => 'share-louvered-floodlight-v1'
  return mat
}

export function floodlightHaloGeometry(
  height = DEFAULT_HEIGHT,
): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(11.5, 6.5)
  g.rotateX(HEAD_TILT)
  g.translate(0, height - 0.04, 0.36)
  return g
}

function paintFloodlightHaloTexture(): HTMLCanvasElement {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    0,
    size / 2,
    size / 2,
    size / 2,
  )
  grad.addColorStop(0, 'rgba(255,253,245,0.9)')
  grad.addColorStop(0.14, 'rgba(238,246,248,0.52)')
  grad.addColorStop(0.36, 'rgba(218,236,242,0.16)')
  grad.addColorStop(0.72, 'rgba(200,225,235,0.035)')
  grad.addColorStop(1, 'rgba(200,225,235,0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)
  return canvas
}

export function floodlightHaloMaterial(): THREE.MeshBasicMaterial {
  const map = assets.get(
    'env/floodlightHaloTex',
    () => {
      const t = new THREE.CanvasTexture(paintFloodlightHaloTexture())
      t.colorSpace = THREE.SRGBColorSpace
      return t
    },
    (t) => t.dispose(),
  )
  return new THREE.MeshBasicMaterial({
    map,
    color: 0xeef6f8,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    toneMapped: false,
  })
}

export const floodlight = defineModel({
  ...models.floodlight,
  parameters: {
    height: {
      label: 'Height (m)',
      initial: DEFAULT_HEIGHT,
      min: 10,
      max: 30,
      step: 0.5,
    },
  },
  create({ height = DEFAULT_HEIGHT }: { height?: number } = {}) {
    const shared = height === DEFAULT_HEIGHT
    const towerGeo = shared
      ? assets.geometry('env/floodlight', () => floodlightTowerGeometry(height))
      : floodlightTowerGeometry(height)
    const panelGeo = shared
      ? assets.geometry('env/floodlightPanel', () =>
          floodlightPanelGeometry(height),
        )
      : floodlightPanelGeometry(height)
    const haloGeo = shared
      ? assets.geometry('env/floodlightHalo', () =>
          floodlightHaloGeometry(height),
        )
      : floodlightHaloGeometry(height)
    const tower = new THREE.Mesh(
      towerGeo,
      assets.material('env/floodlightMat', floodlightTowerMaterial),
    )
    const panel = new THREE.Mesh(
      panelGeo,
      assets.material('env/floodlightPanelMat', floodlightPanelMaterial),
    )
    const halo = new THREE.Mesh(
      haloGeo,
      assets.material('env/floodlightHaloMat', floodlightHaloMaterial),
    )
    tower.castShadow = tower.receiveShadow = true
    const content = new THREE.Group().add(tower, panel, halo)
    return createInstance(content, {
      origin: 'ground',
      owned: (mesh) =>
        !shared
          ? [mesh === tower ? towerGeo : mesh === panel ? panelGeo : haloGeo]
          : [],
    })
  },
})

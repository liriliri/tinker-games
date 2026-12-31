import { MeshStandardNodeMaterial } from 'three/webgpu'
import { applyGroundProbe } from '../../../../../shaders/lighting/groundProbe.tsl'
import * as THREE from 'three'

// RGB is road reflectance, alpha is the trackside band.
const ENV_GROUND = { value: new THREE.Vector4(0.13, 0.124, 0.118, 0.4) }

// Sky pedestal, contrast gain and highlight knee.
const ENV_SKY_CURVE = { value: new THREE.Vector3(0.45, 1.6, 0.9) }

const ENV_DEBUG = (() => {
  if (typeof location === 'undefined') return 0
  const v = new URLSearchParams(location.search).get('envdbg')
  return v ? parseInt(v, 10) : 0
})()

// Compensate for scene environment intensity so specular gains stay in unit exposure.
const ENV_SPEC_NORM = 1 / 2.15

export function setEnvGain<T extends THREE.Material>(
  mat: T,
  diffuse: number,
  specular: number,
  desat?: number,
): T {
  const g = mat.userData && mat.userData.envGain
  if (!g || !g.isVector3) return mat
  g.set(diffuse, specular * ENV_SPEC_NORM, desat ?? g.z)
  return mat
}

export function envResponse<T extends THREE.Material>(
  mat: T,
  diffuse: number,
  specular: number,
  desat = 0,
): T {
  const gain = new THREE.Vector3(diffuse, specular * ENV_SPEC_NORM, desat)
  mat.userData.envGain = gain
  mat.userData.apexGround = ENV_GROUND.value
  mat.userData.apexSkyCurve = ENV_SKY_CURVE.value
  if (mat instanceof MeshStandardNodeMaterial) {
    applyGroundProbe(mat, gain, ENV_GROUND, ENV_SKY_CURVE, Boolean(ENV_DEBUG))
  }
  const baseClone = mat.clone.bind(mat)
  mat.clone = function cloneWithEnv(this: THREE.Material): THREE.Material {
    const c = baseClone() as THREE.Material
    if (c instanceof MeshStandardNodeMaterial) c.envNode = null
    return envResponse(c, gain.x, specular, gain.z)
  } as unknown as () => T
  return mat
}

// Presets use diffuse gain, specular gain and specular desaturation.
export const PAINT_ENV = [1.25, 1.0, 0.75]

export const CARBON_ENV = [1.7, 1.3, 0.55]
export const CARBON_MATTE_ENV = [1.4, 1.9, 0.9]

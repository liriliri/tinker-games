import { liveryBaseColour } from '../livery/baseColour'
import { MeshPhysicalNodeMaterial } from 'three/webgpu'
import {
  abs,
  atan,
  clamp,
  dot,
  float,
  length,
  materialColor,
  materialEmissive,
  materialRoughness,
  mix,
  normalWorld,
  positionLocal,
  reference,
  sin,
  smoothstep,
  vec3,
} from 'three/tsl'
import { applyTyreDeformation } from '../../../../../shaders/deformation/tyreDeformation.tsl'
import { setEnvGain } from '../materials/environment'
import { COVER_OUTER, blurTexture } from './geometry'
import { LINK_TEXTURE_KEYS, type TyreMaps, type WheelMaterials } from './types'
import {
  TYRE_RADIUS,
  TYRE_SQUASH_STATIC,
  tyreBulge,
  bandColour,
} from './tyre'
import * as THREE from 'three'

import { DISC_RADIUS, DISC_BAND_IN, applyHeat } from './brakes'

// WheelSet disposes the per-corner clones. This factory owns the shared wheel materials.
export class WheelMaterialFactory {
  constructor(private readonly materials: WheelMaterials) {}
  private _flangeMat?: MeshPhysicalNodeMaterial
  private _nutMat?: MeshPhysicalNodeMaterial
  private _bandMat?: THREE.MeshPhysicalMaterial
  private _coverMat?: MeshPhysicalNodeMaterial
  private linkTextures: THREE.Texture[] = []
  private _linkMat?: MeshPhysicalNodeMaterial
  private _marbleMat?: THREE.MeshStandardMaterial
  blurMaterial?: THREE.MeshBasicMaterial

  makeTyre(maps: TyreMaps, halfWidth: number) {
    const m = this.materials.tyre.clone()
    m.map = maps.map
    m.normalMap = maps.normalMap
    m.normalScale = new THREE.Vector2(0.72, 0.72)
    m.aoMap = m.roughnessMap = m.metalnessMap = maps.ormMap
    m.roughness = 1.0
    m.metalness = 0.0
    m.color = new THREE.Color(0xffffff)
    m.sheen = 0.15
    m.sheenRoughness = 0.8
    m.sheenColor = new THREE.Color(0x33353d)
    setEnvGain(m, 0.85, 1.3)
    const deformation = applyTyreDeformation(m, {
      radius: TYRE_RADIUS,
      halfWidth,
      squash: TYRE_SQUASH_STATIC,
      bulge: tyreBulge(TYRE_SQUASH_STATIC),
    })
    return { tyreMat: m, deformation }
  }

  flange(): MeshPhysicalNodeMaterial {
    if (!this._flangeMat) {
      const m = this.materials.metal.clone()
      m.color = new THREE.Color(0xb6bac0)
      m.roughness = 0.22
      m.metalness = 1.0
      m.anisotropy = 0.72
      m.side = THREE.DoubleSide
      setEnvGain(m, 1.0, 1.35)
      this._flangeMat = m
    }
    return this._flangeMat
  }

  nut(): MeshPhysicalNodeMaterial {
    if (!this._nutMat) {
      const m = this.materials.titanium.clone()
      m.color = new THREE.Color(0x8d7f6e)
      m.roughness = 0.3
      m.metalness = 1.0
      m.anisotropy = 0.55
      setEnvGain(m, 1.0, 1.3)
      this._nutMat = m
    }
    return this._nutMat
  }

  band(compound: string): THREE.MeshPhysicalMaterial {
    if (!this._bandMat) {
      this._bandMat = new THREE.MeshPhysicalMaterial({
        color: bandColour(compound),
        roughness: 0.62,
        metalness: 0.0,
        clearcoat: 0.25,
        clearcoatRoughness: 0.5,
        envMapIntensity: 0.55,
      })
    }
    return this._bandMat
  }

  cover(): MeshPhysicalNodeMaterial {
    if (!this._coverMat) {
      const m = this.materials.paintSecondary.clone()
      const base = liveryBaseColour(this.materials.paint.map)
      const mx = Math.max(base.r, base.g, base.b, 1e-4)
      const K = 0.2
      const BINDER = 0.32
      m.color = base.multiplyScalar(K).addScalar(mx * K * BINDER)
      m.roughness = 0.28
      m.metalness = 0.0
      m.clearcoat = 1.0
      m.clearcoatRoughness = 0.085
      setEnvGain(m, 0.55, 0.78)
      m.vertexColors = false
      if (m instanceof MeshPhysicalNodeMaterial) {
        const r = length(positionLocal.yz).mul(1 / COVER_OUTER)
        const a = atan(positionLocal.z, positionLocal.y)
        const turn = sin(a.mul(190.0)).mul(0.5).add(0.5)
        const dustNoise = float(0.5)
          .add(sin(a.mul(11.0).add(r.mul(26.0))).mul(0.25))
          .add(sin(a.mul(23.0).sub(r.mul(41.0))).mul(0.25))
        const dustRough = smoothstep(0.3, 0.98, r).mul(dustNoise)
        const dustShade = smoothstep(0.36, 1.0, r).mul(dustNoise)
        const bolts = smoothstep(0.034, 0.0, abs(r.sub(0.385))).mul(
          smoothstep(0.62, 1.0, abs(sin(a.mul(3.0)))),
        )
        const well = smoothstep(0.0, 0.4, r)
        const flange = float(1.0).sub(smoothstep(0.9, 1.04, r).mul(0.22))
        const k = mix(0.74, 1.0, well).mul(flange)
        const grey = dot(materialColor, vec3(0.35, 0.42, 0.23))
          .mul(1.3)
          .add(vec3(0.006, 0.005, 0.004))
        m.colorNode = mix(materialColor, grey, dustShade.mul(0.1)).mul(
          vec3(k, k.mul(mix(1.05, 1.0, well)), k.mul(mix(1.18, 1.0, well))),
        )
        m.roughnessNode = clamp(
          materialRoughness
            .add(turn.mul(0.042).mul(smoothstep(0.25, 1.0, r)))
            .add(dustRough.mul(0.085))
            .sub(bolts.mul(0.1)),
          0.03,
          1.0,
        )
      }
      this._coverMat = m
    }
    return this._coverMat
  }

  link(): MeshPhysicalNodeMaterial {
    if (!this._linkMat) {
      const m = this.materials.carbonMatte.clone()
      const seen = new Map<THREE.Texture, THREE.Texture>()
      for (const k of LINK_TEXTURE_KEYS) {
        const t = m[k]
        if (!t) continue
        let c = seen.get(t)
        if (!c) {
          c = t.clone()
          c.repeat.set(0.55, 1.85)
          c.needsUpdate = true
          seen.set(t, c)
          this.linkTextures.push(c)
        }
        m[k] = c
      }
      m.color = new THREE.Color(0x3a3b3f)
      m.roughness = 1.0
      m.metalness = 0.1
      m.normalScale = new THREE.Vector2(0.55, 0.55)
      m.clearcoat = 0.65
      m.clearcoatRoughness = 0.24
      setEnvGain(m, 0.9, 0.72)
      this._linkMat = m
    }
    return this._linkMat
  }

  disc(): MeshPhysicalNodeMaterial {
    const m = this.materials.brakeDisc.clone()
    m.color = new THREE.Color(0x585450)
    m.roughness = 0.72
    m.metalness = 0.22
    setEnvGain(m, 0.85, 1.3)
    m.emissive = new THREE.Color(0x000000)
    m.emissiveIntensity = 1.0
    m.userData.heat = 0
    const heatUniforms = {
      uGlowHot: { value: new THREE.Color(0, 0, 0) },
      uGlowCool: { value: new THREE.Color(0, 0, 0) },
    }
    m.userData.heatUniforms = heatUniforms
    if (m instanceof MeshPhysicalNodeMaterial) {
      const r = length(positionLocal.yz).mul(1 / DISC_RADIUS)
      const hot = reference('value', 'color', heatUniforms.uGlowHot)
      const cool = reference('value', 'color', heatUniforms.uGlowCool)
      const g = smoothstep(DISC_BAND_IN, 0.79, r).mul(
        float(1.0).sub(smoothstep(0.93, 1.005, r).mul(0.34)),
      )
      m.emissiveNode = materialEmissive.add(
        mix(cool, hot, smoothstep(0.12, 0.96, g)).mul(g),
      )
    }
    applyHeat(m, m.userData.heat)
    return m
  }

  duct(side: number): MeshPhysicalNodeMaterial {
    const m = this.materials.brakeDuct.clone()
    m.emissive = new THREE.Color(0x000000)
    m.emissiveIntensity = 1.0
    m.userData.heat = 0
    const heatUniforms = {
      uGlowHot: { value: new THREE.Color(0, 0, 0) },
      uGlowCool: { value: new THREE.Color(0, 0, 0) },
    }
    m.userData.heatUniforms = heatUniforms
    if (m instanceof MeshPhysicalNodeMaterial) {
      const r = length(positionLocal.yz).mul(1 / DISC_RADIUS)
      const a = positionLocal.x.mul(side)
      const hot = reference('value', 'color', heatUniforms.uGlowHot)
      const cool = reference('value', 'color', heatUniforms.uGlowCool)
      const g = smoothstep(0.44, 0.86, r)
        .mul(float(1.0).sub(smoothstep(1.2, 1.58, r)))
        .mul(smoothstep(-0.13, -0.095, a))
      const sky = float(0.34).add(
        clamp(normalWorld.y.mul(0.5).add(0.5), 0.0, 1.0).mul(0.66),
      )
      const aperture = smoothstep(0.01, 0.07, a).mul(
        mix(0.55, 1.0, smoothstep(0.3, 1.1, r)),
      )
      m.emissiveNode = materialEmissive
        .add(mix(cool, hot, 0.46).mul(g).mul(0.78))
        .add(vec3(0.207, 0.216, 0.242).mul(sky).mul(aperture))
        .add(vec3(0.168, 0.117, 0.079).mul(aperture))
    }
    applyHeat(m, m.userData.heat, false)
    return m
  }

  marble(): THREE.MeshStandardMaterial {
    if (!this._marbleMat) {
      this._marbleMat = new THREE.MeshStandardMaterial({
        color: 0x1a1a1c,
        roughness: 0.72,
        metalness: 0.0,
        envMapIntensity: 0.7,
      })
    }
    return this._marbleMat
  }

  blur(): THREE.MeshBasicMaterial {
    if (!this.blurMaterial) {
      const cover = this.cover().color
      const lift = 0.55
      const tint = cover
        .clone()
        .multiplyScalar(1 - lift)
        .addScalar(Math.max(cover.r, cover.g, cover.b) * lift + 0.02)
      this.blurMaterial = new THREE.MeshBasicMaterial({
        map: blurTexture(),
        color: tint,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: true,
      })
    }
    return this.blurMaterial
  }

  dispose(): void {
    this._bandMat?.dispose()
    this._coverMat?.dispose()
    this._flangeMat?.dispose()
    this._nutMat?.dispose()
    for (const texture of this.linkTextures) texture.dispose()
    this.linkTextures.length = 0
    this._linkMat?.dispose()
    this._marbleMat?.dispose()
    this.blurMaterial?.dispose()
  }
}

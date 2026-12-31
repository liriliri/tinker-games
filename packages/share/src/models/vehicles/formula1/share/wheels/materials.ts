import { tyreDeformation } from '../../../../../shaders/deformation/tyreDeformation'
import { setEnvGain } from '../materials/environment'
import {
  COVER_OUTER,
  COVER_ROUGH_GLSL,
  COVER_SHADE_GLSL,
  blurTexture,
} from './geometry'
import { LINK_TEXTURE_KEYS, type TyreMaps, type WheelMaterials } from './types'
import {
  TYRE_RADIUS,
  TYRE_SQUASH_STATIC,
  tyreBulge,
  bandColour,
  liveryBaseColour,
} from './tyre'
import * as THREE from 'three'
import { chainCompile } from '../../../../../lib/shaders/chainCompile'

import { DISC_RADIUS, DISC_BAND_IN, applyHeat } from './brakes'

// WheelSet disposes the per-corner clones. This factory owns the shared wheel materials.
export class WheelMaterialFactory {
  constructor(private readonly materials: WheelMaterials) {}
  private _flangeMat?: THREE.MeshPhysicalMaterial
  private _nutMat?: THREE.MeshPhysicalMaterial
  private _bandMat?: THREE.MeshPhysicalMaterial
  private _coverMat?: THREE.MeshPhysicalMaterial
  private linkTextures: THREE.Texture[] = []
  private _linkMat?: THREE.MeshPhysicalMaterial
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
    const deformation = tyreDeformation.apply(m, {
      radius: TYRE_RADIUS,
      halfWidth,
      squash: TYRE_SQUASH_STATIC,
      bulge: tyreBulge(TYRE_SQUASH_STATIC),
    })
    return { tyreMat: m, deformation }
  }

  flange(): THREE.MeshPhysicalMaterial {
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

  nut(): THREE.MeshPhysicalMaterial {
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

  cover(): THREE.MeshPhysicalMaterial {
    if (!this._coverMat) {
      const m = this.materials.paintSecondary.clone()
      const base = liveryBaseColour(this.materials.paint)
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
      chainCompile(m, 'apex-wheelcover', (shader) => {
        shader.vertexShader =
          'varying float vCoverR;\nvarying float vCoverA;\n' +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
           vCoverR = length(position.yz) * ${(1 / COVER_OUTER).toFixed(5)};
           vCoverA = atan(position.z, position.y);`,
          )
        shader.fragmentShader =
          'varying float vCoverR;\nvarying float vCoverA;\n' +
          shader.fragmentShader
            .replace(
              '#include <color_fragment>',
              `#include <color_fragment>\n${COVER_SHADE_GLSL}`,
            )
            .replace(
              '#include <roughnessmap_fragment>',
              `#include <roughnessmap_fragment>\n${COVER_ROUGH_GLSL}`,
            )
      })
      this._coverMat = m
    }
    return this._coverMat
  }

  link(): THREE.MeshPhysicalMaterial {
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

  disc(): THREE.MeshPhysicalMaterial {
    const m = this.materials.brakeDisc.clone()
    m.color = new THREE.Color(0x585450)
    m.roughness = 0.72
    m.metalness = 0.22
    setEnvGain(m, 0.85, 1.3)
    m.emissive = new THREE.Color(0x000000)
    m.emissiveIntensity = 1.0
    m.userData.heat = 0
    m.userData.heatUniforms = null
    chainCompile(m, 'apex-brakedisc', (shader) => {
      shader.uniforms.uGlowHot = { value: new THREE.Color(0, 0, 0) }
      shader.uniforms.uGlowCool = { value: new THREE.Color(0, 0, 0) }
      shader.vertexShader =
        'varying float vDiscR;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
         vDiscR = length(position.yz) * ${(1 / DISC_RADIUS).toFixed(5)};`,
        )
      shader.fragmentShader =
        `
        uniform vec3 uGlowHot; uniform vec3 uGlowCool; varying float vDiscR;
      ` +
        shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
         {
           float g = smoothstep(${DISC_BAND_IN.toFixed(3)}, 0.790, vDiscR);
           g *= 1.0 - 0.34 * smoothstep(0.930, 1.005, vDiscR);
           totalEmissiveRadiance += mix(uGlowCool, uGlowHot, smoothstep(0.12, 0.96, g)) * g;
         }`,
        )
      m.userData.heatUniforms = shader.uniforms
      applyHeat(m, m.userData.heat)
    })
    return m
  }

  duct(side: number): THREE.MeshPhysicalMaterial {
    const m = this.materials.brakeDuct.clone()
    m.emissive = new THREE.Color(0x000000)
    m.emissiveIntensity = 1.0
    m.userData.heat = 0
    m.userData.heatUniforms = null
    chainCompile(m, 'apex-brakeduct', (shader) => {
      shader.uniforms.uGlowHot = { value: new THREE.Color(0, 0, 0) }
      shader.uniforms.uGlowCool = { value: new THREE.Color(0, 0, 0) }
      shader.uniforms.uOut = { value: side }
      shader.vertexShader =
        'varying float vDuctR;\nvarying float vDuctA;\nuniform float uOut;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
         vDuctR = length(position.yz) * ${(1 / DISC_RADIUS).toFixed(5)};
         vDuctA = position.x * uOut;`,
        )
      shader.fragmentShader =
        `
        uniform vec3 uGlowHot; uniform vec3 uGlowCool; varying float vDuctR; varying float vDuctA;
      ` +
        shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
         {
           float g = smoothstep(0.44, 0.86, vDuctR) * (1.0 - smoothstep(1.20, 1.58, vDuctR));
           g *= smoothstep(-0.13, -0.095, vDuctA);
           totalEmissiveRadiance += mix(uGlowCool, uGlowHot, 0.46) * g * 0.78;

           vec3 wN = inverseTransformDirection(normal, viewMatrix);
           float sky = 0.34 + 0.66 * clamp(wN.y * 0.5 + 0.5, 0.0, 1.0);
           float aperture = smoothstep(0.010, 0.070, vDuctA)
             * mix(0.55, 1.0, smoothstep(0.30, 1.10, vDuctR));
           totalEmissiveRadiance += vec3(0.207, 0.216, 0.242) * sky * aperture;
           totalEmissiveRadiance += vec3(0.168, 0.117, 0.079) * aperture;
         }`,
        )
      m.userData.heatUniforms = shader.uniforms
      applyHeat(m, m.userData.heat, false)
    })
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

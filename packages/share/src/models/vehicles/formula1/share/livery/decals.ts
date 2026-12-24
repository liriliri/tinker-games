import { assets } from '../assets'
import {
  ctx2d,
  makeCanvas,
  type Canvas2D,
} from '../../../../../lib/textures/canvas'
import type { CarEntry, Team, Driver } from '../types'
import * as THREE from 'three'

export interface TeamDecalMaterials {
  extra: THREE.Material[]
}

export function buildTeamDecals(
  entry: CarEntry,
  materials: TeamDecalMaterials,
): THREE.Group {
  const group = new THREE.Group()
  group.name = 'teamDecals'

  const panelGeo = assets.geometry(
    'livery/panelGeo',
    () => new THREE.PlaneGeometry(0.2, 0.17),
  )
  const panelMat = new THREE.MeshPhysicalMaterial({
    map: numberPanelTexture(entry.team, entry.driver),
    roughness: 0.34,
    metalness: 0.0,
    clearcoat: 0.8,
    clearcoatRoughness: 0.1,
    envMapIntensity: 1.0,
  })
  materials.extra.push(panelMat)
  for (const side of [-1, 1]) {
    const m = new THREE.Mesh(panelGeo, panelMat)
    m.position.set(side * 0.5335, 0.655, 2.275)
    m.rotation.y = (side * Math.PI) / 2
    m.castShadow = false
    m.receiveShadow = true
    group.add(m)
  }

  return group
}

export function numberPanelTextureKey(team: Team, driver?: Driver): string {
  return `livery/panel/${team.id}/${driver?.number ?? 0}`
}

export function numberPanelTexture(
  team: Team,
  driver?: Driver,
): THREE.CanvasTexture<Canvas2D> {
  return assets.texture(numberPanelTextureKey(team, driver), () => {
    const W = 256,
      H = 256
    const canvas = makeCanvas(W, H)
    const ctx = ctx2d(canvas)
    ctx.fillStyle = '#f4f6f8'
    ctx.fillRect(0, 0, W, H)
    ctx.fillStyle = team.accent
    ctx.fillRect(0, H * 0.8, W, H * 0.2)
    ctx.fillStyle = '#0d0f13'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = `900 ${H * 0.62}px "Helvetica Neue", Helvetica, Arial, sans-serif`
    ctx.fillText(
      String(driver?.number ?? team.drivers[0].number),
      W / 2,
      H * 0.4,
    )
    ctx.font = `800 ${H * 0.13}px "Helvetica Neue", Helvetica, Arial, sans-serif`
    ctx.letterSpacing = `${H * 0.02}px`
    ctx.fillStyle = '#0d0f13'
    ctx.fillText(driver?.code ?? team.short, W / 2, H * 0.9)
    const tex = new THREE.CanvasTexture<Canvas2D>(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 16
    tex.needsUpdate = true
    return tex
  })
}

import { assets } from '../assets'
import {
  ctx2d,
  makeCanvas,
  type Canvas2D,
} from '../../../../../lib/textures/canvas'
import { LIVERY_H, LIVERY_SS, LIVERY_W } from './constants'
import { basecoatTeam, paintDefault } from './markings'
import type { Driver, Team } from '../types'
import * as THREE from 'three'

export function liveryTextureKey(
  team: Team,
  driver?: Driver,
  highResolution = false,
): string {
  const key = `livery/${team.id}/${team.sponsorIndex ?? 0}/${driver?.number ?? 0}`
  return highResolution ? `${key}/high` : key
}

export function buildLiveryTexture(
  team: Team,
  driver?: Driver,
  seat?: number,
  highResolution = false,
): THREE.CanvasTexture<Canvas2D> {
  const key = liveryTextureKey(team, driver, highResolution)
  const s = seat ?? (driver ? Math.max(0, team.drivers.indexOf(driver)) : 0)
  return assets.texture(key, () => {
    const SW = LIVERY_W * LIVERY_SS,
      SH = LIVERY_H * LIVERY_SS
    const big = makeCanvas(SW, SH)
    ;(team.paint ?? paintDefault)(
      ctx2d(big),
      SW,
      SH,
      basecoatTeam(team),
      driver,
      s,
    )

    const canvas = highResolution ? big : makeCanvas(LIVERY_W, LIVERY_H)
    if (!highResolution) {
      const ctx = ctx2d(canvas)
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(big, 0, 0, SW, SH, 0, 0, LIVERY_W, LIVERY_H)
    }

    const tex = new THREE.CanvasTexture<Canvas2D>(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    // Canvas Y already follows body V.
    tex.flipY = false
    tex.wrapS = THREE.ClampToEdgeWrapping
    tex.wrapT = THREE.RepeatWrapping
    tex.anisotropy = 16
    tex.minFilter = THREE.LinearMipmapLinearFilter
    tex.needsUpdate = true
    return tex
  })
}

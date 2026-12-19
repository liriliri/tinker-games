/**
 * Baking the livery canvas into a texture.
 */

import { assets } from '../../../../lib/assets'
import { makeCanvas, type Canvas2D } from '../../../../lib/procedural'
import { LIVERY_H, LIVERY_SS, LIVERY_W } from './liveryConstants'
import { basecoatTeam, paintDefault } from './liveryMarkings'
import { ctx2d } from './liveryPainter'
import type { Driver, Team } from './types'
import * as THREE from 'three'

export function buildLiveryTexture(
  team: Team,
  driver?: Driver,
  seat?: number,
): THREE.CanvasTexture<Canvas2D> {
  const key = `livery/${team.id}/${driver?.number ?? 0}`
  const s = seat ?? (driver ? Math.max(0, team.drivers.indexOf(driver)) : 0)
  return assets.texture(key, () => {
    // SUPERSAMPLE. Canvas2D antialiases a glyph against its own destination
    // pixels only, so 26 mm statutory small print — 14 px of cap height at
    // 2048 wide, squashed 0.70 in x on the flanks — came out of the rasteriser
    // already fringed, and then went through mip generation on top. Painting at
    // 2x and box-downsampling gives every edge 4 samples per output texel for
    // one transient canvas and ZERO extra VRAM — which is why this is the fix
    // rather than doubling LIVERY_W/H at 20 cars x 32 MB.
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

    const canvas = makeCanvas(LIVERY_W, LIVERY_H)
    const ctx = ctx2d(canvas)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(big, 0, 0, SW, SH, 0, 0, LIVERY_W, LIVERY_H)

    const tex = new THREE.CanvasTexture<Canvas2D>(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.flipY = false // canvas Y maps straight to v; see BODY-UV SPACE above
    tex.wrapS = THREE.ClampToEdgeWrapping
    tex.wrapT = THREE.RepeatWrapping
    tex.anisotropy = 16
    tex.minFilter = THREE.LinearMipmapLinearFilter
    tex.needsUpdate = true
    return tex
  })
}

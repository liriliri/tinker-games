import { defineTexture } from '../defineTexture'
import textures from './textures'
import * as THREE from 'three'
import { makeRng, hashSeed } from '../../lib/textures/noise'
import { makeCanvas, ctx2d, type Canvas2D } from '../../lib/textures/canvas'

function wrap(
  size: number,
  left: number,
  top: number,
  right: number,
  bottom: number,
  draw: (dx: number, dy: number) => void,
) {
  for (let dy = -size; dy <= size; dy += size) {
    if (bottom + dy <= 0 || top + dy >= size) continue
    for (let dx = -size; dx <= size; dx += size) {
      if (right + dx <= 0 || left + dx >= size) continue
      draw(dx, dy)
    }
  }
}

// Tile in world XZ. R = crack seal, G = patches, B = tone.
export const DETAIL_WORLD_SIZE = 48

function create(): THREE.CanvasTexture<Canvas2D> {
  // About 23 mm per pixel to resolve narrow crack seals.
  const S = 2048
  const cv = makeCanvas(S, S)
  const g = ctx2d(cv)
  const rng = makeRng(hashSeed('track/detail'))

  const PX = S / DETAIL_WORLD_SIZE // pixels per metre
  const m = (metres: number): number => metres * PX

  // B — the smallest tone radius is still 35 px at quarter resolution.
  // Wrap before upsampling, including the border sampled by interpolation.
  const toneScale = 4
  const toneSize = S / toneScale
  const tone = makeCanvas(toneSize + 2, toneSize + 2)
  const toneCtx = ctx2d(tone)
  toneCtx.fillStyle = '#000060'
  toneCtx.fillRect(0, 0, tone.width, tone.height)
  toneCtx.globalCompositeOperation = 'lighter'
  for (let i = 0; i < 70; i++) {
    const x = rng() * toneSize
    const y = rng() * toneSize
    const r = rng.range(m(3.3), m(14)) / toneScale
    const a = rng.range(0.05, 0.3)
    wrap(toneSize, x - r - 1, y - r - 1, x + r + 1, y + r + 1, (dx, dy) => {
      const cx = x + dx + 1
      const cy = y + dy + 1
      const grd = toneCtx.createRadialGradient(cx, cy, 0, cx, cy, r)
      grd.addColorStop(0, `rgba(0,0,255,${a})`)
      grd.addColorStop(1, 'rgba(0,0,255,0)')
      toneCtx.fillStyle = grd
      toneCtx.fillRect(cx - r, cy - r, r * 2, r * 2)
    })
  }
  g.drawImage(
    tone,
    -toneScale,
    -toneScale,
    tone.width * toneScale,
    tone.height * toneScale,
  )
  g.globalCompositeOperation = 'lighter'

  // G — blur each repair once on a bounded scratch canvas, then copy its
  // pixels across the tile edges. Keep full resolution for the soft edges.
  const patch = makeCanvas(1, 1)
  const patchCtx = ctx2d(patch)
  const repairs = [
    {
      count: 20,
      width: [7, 24],
      height: [4, 12],
      angle: 0.5,
      alpha: [0.45, 0.95],
      feather: 0.14,
    },
    {
      count: 34,
      width: [0.8, 3.4],
      height: [0.6, 2.6],
      angle: 0.6,
      alpha: [0.55, 1],
      feather: 0.05,
    },
  ] as const
  for (const {
    count,
    width: [minW, maxW],
    height: [minH, maxH],
    angle,
    alpha,
    feather,
  } of repairs) {
    const blur = Math.round(m(feather))
    const pad = blur * 3 + 2
    const maxSide = Math.ceil(m(Math.hypot(maxW, maxH))) + pad * 2 + 2
    patch.width = patch.height = maxSide
    for (let i = 0; i < count; i++) {
      const x = rng() * S
      const y = rng() * S
      const w = rng.range(m(minW), m(maxW))
      const h = rng.range(m(minH), m(maxH))
      const rot = rng.range(-angle, angle)
      const a = rng.range(alpha[0], alpha[1])
      const cos = Math.cos(rot)
      const sin = Math.abs(Math.sin(rot))
      const rx = (w * cos + h * sin) / 2 + pad
      const ry = (w * sin + h * cos) / 2 + pad
      const left = Math.floor(x - rx)
      const top = Math.floor(y - ry)
      const right = Math.ceil(x + rx)
      const bottom = Math.ceil(y + ry)
      const width = right - left
      const height = bottom - top
      patchCtx.clearRect(0, 0, width, height)
      patchCtx.save()
      patchCtx.translate(x - left, y - top)
      patchCtx.rotate(rot)
      if ('filter' in patchCtx) patchCtx.filter = `blur(${blur}px)`
      patchCtx.fillStyle = `rgba(0,255,0,${a})`
      patchCtx.fillRect(-w / 2, -h / 2, w, h)
      patchCtx.restore()
      wrap(S, left, top, right, bottom, (dx, dy) => {
        g.drawImage(
          patch,
          0,
          0,
          width,
          height,
          left + dx,
          top + dy,
          width,
          height,
        )
      })
    }
  }

  // R — limit turns to 5° per metre. A wider halo keeps seals visible in distant mips.
  g.lineCap = 'round'
  g.lineJoin = 'round'
  const MAX_TURN_PER_M = (5 * Math.PI) / 180
  const runs: Array<{ path: Array<[number, number]>; lw: number; a: number }> =
    []
  for (let i = 0; i < 22; i++) {
    let x = rng() * S,
      y = rng() * S
    // Cracks reflect off the paving grid, so start them near an axis.
    let dir =
      (rng() < 0.55 ? 0 : Math.PI / 2) +
      rng.range(-0.5, 0.5) +
      (rng() < 0.5 ? 0 : Math.PI)
    const segs = rng.int(5, 11)
    const path: Array<[number, number]> = [[x, y]]
    for (let k = 0; k < segs; k++) {
      const lenM = rng.range(2.2, 5.5)
      dir += rng.range(-1, 1) * MAX_TURN_PER_M * lenM
      x += Math.cos(dir) * m(lenM)
      y += Math.sin(dir) * m(lenM)
      path.push([x, y])
    }
    runs.push({ path, lw: rng.range(m(0.1), m(0.2)), a: rng.range(0.55, 0.95) })
    // Branches: a reflective crack forks at a shallow angle off the trunk.
    if (rng() < 0.75) {
      const j = rng.int(1, path.length - 1)
      let bx = path[j][0],
        by = path[j][1]
      let bdir =
        Math.atan2(path[j][1] - path[j - 1][1], path[j][0] - path[j - 1][0]) +
        rng.range(0.5, 1.1) * (rng() < 0.5 ? -1 : 1)
      const bp: Array<[number, number]> = [[bx, by]]
      for (let k = 0, n2 = rng.int(2, 5); k < n2; k++) {
        const lenM = rng.range(1.4, 3.6)
        bdir += rng.range(-1, 1) * MAX_TURN_PER_M * lenM * 1.6
        bx += Math.cos(bdir) * m(lenM)
        by += Math.sin(bdir) * m(lenM)
        bp.push([bx, by])
      }
      runs.push({
        path: bp,
        lw: rng.range(m(0.06), m(0.13)),
        a: rng.range(0.4, 0.8),
      })
    }
  }
  const stroke = (
    r: { path: Array<[number, number]>; lw: number; a: number },
    widthScale: number,
    alphaScale: number,
  ): void => {
    g.strokeStyle = `rgba(255,0,0,${Math.min(1, r.a * alphaScale)})`
    g.lineWidth = r.lw * widthScale
    let left = Infinity
    let right = -Infinity
    let top = Infinity
    let bottom = -Infinity
    for (const [x, y] of r.path) {
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    }
    const pad = g.lineWidth / 2 + 1
    wrap(S, left - pad, top - pad, right + pad, bottom + pad, (dx, dy) => {
      g.beginPath()
      g.moveTo(r.path[0][0] + dx, r.path[0][1] + dy)
      for (let k = 1; k < r.path.length; k++)
        g.lineTo(r.path[k][0] + dx, r.path[k][1] + dy)
      g.stroke()
    })
  }
  for (const r of runs) stroke(r, 2.9, 0.26) // weathering halo
  for (const r of runs) stroke(r, 1.0, 1.0) // sealant band

  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.NoColorSpace
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.anisotropy = 8
  tex.needsUpdate = true
  return tex
}

export const asphaltDetail = defineTexture({
  ...textures.asphaltDetail,
  create,
})
export default textures.asphaltDetail

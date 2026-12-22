import { defineTexture } from '../defineTexture'
import textures from './textures'
import type * as THREE from 'three'
import {
  canvas2d,
  canvasTexture,
  type Canvas2D,
} from '../../lib/textures/canvas'
import { makeRng, hashSeed } from '../../lib/textures/noise'
import { cached } from '../../lib/textures/surface'

export const CROWD_COLS = 8
export const CROWD_ROWS = 4

export interface CrowdOptions {
  /** Size of one atlas cell in pixels. */
  size?: number
}

function create(options: CrowdOptions = {}): THREE.CanvasTexture<Canvas2D> {
  const { size: cell = 64 } = options
  return cached(`crowd:${cell}`, () => {
    const W = cell * CROWD_COLS
    const H = cell * CROWD_ROWS
    const { c, x } = canvas2d(W, H)
    x.clearRect(0, 0, W, H)
    const rng = makeRng(hashSeed('crowd'))
    const shirts = [
      '#2b3140',
      '#2b3140',
      '#39404e',
      '#39404e',
      '#1b1f28',
      '#1b1f28',
      '#565f6d',
      '#565f6d',
      '#7b8494',
      '#9aa1ac',
      '#d8d5cd',
      '#d8d5cd',
      '#b9b4a8',
      '#8c8578',
      '#3a4f7a',
      '#3a4f7a',
      '#2f5d8c',
      '#6b7f9e',
      '#a33a35',
      '#a33a35',
      '#7d2a28',
      '#c25a4a',
      '#c9a63c',
      '#8a7b3a',
      '#3f7a52',
      '#2f5d43',
      '#8a4a2a',
      '#6d4a7a',
      '#2f7c8a',
      '#b06a8a',
    ]
    const skins = ['#f0c8a0', '#d8a074', '#a86b45', '#6b4326', '#f7d9bd']
    for (let r = 0; r < CROWD_ROWS; r++) {
      for (let cix = 0; cix < CROWD_COLS; cix++) {
        const ox = cix * cell
        const oy = r * cell
        const shirt = rng.pick(shirts)
        const skin = rng.pick(skins)
        const cx = ox + cell * 0.5
        const lean = rng.range(-0.06, 0.06) * cell
        const armsUp = rng() < 0.28
        x.fillStyle = shirt
        x.beginPath()
        x.moveTo(cx - cell * 0.2 + lean, oy + cell * 0.42)
        x.lineTo(cx + cell * 0.2 + lean, oy + cell * 0.42)
        x.lineTo(cx + cell * 0.26, oy + cell * 0.98)
        x.lineTo(cx - cell * 0.26, oy + cell * 0.98)
        x.closePath()
        x.fill()
        x.strokeStyle = shirt
        x.lineWidth = cell * 0.11
        x.lineCap = 'round'
        x.beginPath()
        if (armsUp) {
          x.moveTo(cx - cell * 0.18, oy + cell * 0.5)
          x.lineTo(cx - cell * 0.3, oy + cell * 0.18)
          x.moveTo(cx + cell * 0.18, oy + cell * 0.5)
          x.lineTo(cx + cell * 0.3, oy + cell * 0.18)
        } else {
          x.moveTo(cx - cell * 0.2, oy + cell * 0.48)
          x.lineTo(cx - cell * 0.3, oy + cell * 0.8)
          x.moveTo(cx + cell * 0.2, oy + cell * 0.48)
          x.lineTo(cx + cell * 0.3, oy + cell * 0.8)
        }
        x.stroke()
        x.fillStyle = skin
        x.beginPath()
        x.arc(cx + lean, oy + cell * 0.3, cell * 0.145, 0, Math.PI * 2)
        x.fill()
        x.fillStyle = rng() < 0.5 ? shirt : '#2a2f38'
        x.beginPath()
        x.arc(cx + lean, oy + cell * 0.28, cell * 0.15, Math.PI, Math.PI * 2)
        x.fill()
      }
    }
    return canvasTexture(c)
  })
}

export const crowd = defineTexture({ ...textures.crowd, create })

export default textures.crowd

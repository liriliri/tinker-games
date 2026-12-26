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
        const accent = rng.pick(shirts)
        const skin = rng.pick(skins)
        const cx = ox + cell * 0.5
        const lean = rng.range(-0.06, 0.06) * cell
        const armsUp = rng() < 0.28
        const oneArmUp = !armsUp && rng() < 0.16
        const headX = cx + lean
        const headY = oy + cell * 0.3

        // Torso
        x.fillStyle = shirt
        x.beginPath()
        x.moveTo(cx - cell * 0.2 + lean, oy + cell * 0.42)
        x.lineTo(cx + cell * 0.2 + lean, oy + cell * 0.42)
        x.lineTo(cx + cell * 0.26, oy + cell * 0.98)
        x.lineTo(cx - cell * 0.26, oy + cell * 0.98)
        x.closePath()
        x.fill()

        // Side shading & subtle chest highlight for volume (inspired by f1-rain-race).
        x.fillStyle = 'rgba(10,16,22,0.28)'
        x.fillRect(cx - cell * 0.23, oy + cell * 0.52, cell * 0.08, cell * 0.45)
        x.fillRect(cx + cell * 0.15, oy + cell * 0.5, cell * 0.08, cell * 0.47)
        x.fillStyle = 'rgba(244,240,224,0.22)'
        x.fillRect(cx - cell * 0.09, oy + cell * 0.45, cell * 0.06, cell * 0.28)

        // Jersey stripe (~32%) and racing number (~36%).
        if (rng() < 0.32) {
          x.fillStyle = accent
          x.fillRect(cx - cell * 0.21 + lean, oy + cell * 0.54, cell * 0.42, cell * 0.08)
        }
        if (rng() < 0.36) {
          x.fillStyle = 'rgba(240,236,216,0.72)'
          x.font = `italic 700 ${Math.round(cell * 0.22)}px Arial`
          x.textAlign = 'center'
          x.textBaseline = 'middle'
          x.fillText(String(1 + Math.floor(rng() * 95)), cx + lean, oy + cell * 0.72)
        }

        // Arms and hands
        x.strokeStyle = shirt
        x.lineWidth = cell * 0.11
        x.lineCap = 'round'
        const leftUp = armsUp || oneArmUp
        const rightUp = armsUp
        const lhX = cx - cell * 0.3
        const lhY = oy + cell * (leftUp ? 0.18 : 0.8)
        const rhX = cx + cell * 0.3
        const rhY = oy + cell * (rightUp ? 0.18 : 0.8)
        x.beginPath()
        x.moveTo(cx - cell * 0.19, oy + cell * 0.49)
        x.lineTo(lhX, lhY)
        x.moveTo(cx + cell * 0.19, oy + cell * 0.49)
        x.lineTo(rhX, rhY)
        x.stroke()

        x.fillStyle = skin
        x.beginPath()
        x.arc(lhX, lhY, cell * 0.055, 0, Math.PI * 2)
        x.arc(rhX, rhY, cell * 0.055, 0, Math.PI * 2)
        x.fill()

        // Head and optional baseball cap brim.
        x.fillStyle = skin
        x.beginPath()
        x.arc(headX, headY, cell * 0.145, 0, Math.PI * 2)
        x.fill()

        const hasCap = rng() < 0.45
        const hair = rng.pick(['#251c1a', '#53362d', '#935834', '#c59a64'])
        x.fillStyle = hasCap ? accent : hair
        x.beginPath()
        x.arc(headX, oy + cell * 0.28, cell * 0.15, Math.PI, Math.PI * 2)
        x.fill()
        if (hasCap) {
          x.fillRect(headX - cell * 0.15, oy + cell * 0.24, cell * 0.33, cell * 0.045)
        }

        if (!hasCap && rng() < 0.5) {
          x.strokeStyle = hair
          x.lineWidth = cell * 0.063
          for (const side of [-1, 1]) {
            x.beginPath()
            x.moveTo(headX + side * cell * 0.113, headY - cell * 0.06)
            x.lineTo(headX + side * cell * 0.14, headY + cell * 0.09)
            x.lineTo(headX + side * cell * 0.16, headY + cell * 0.22)
            x.stroke()
          }
        }

        // Translucent rain poncho (~16%), directly inspired by f1-rain-race.
        if (rng() < 0.16) {
          x.fillStyle = 'rgba(188,202,195,0.26)'
          x.beginPath()
          x.moveTo(headX - cell * 0.16, headY + cell * 0.03)
          x.lineTo(cx - cell * 0.3, oy + cell * 0.58)
          x.lineTo(cx - cell * 0.28, oy + cell * 0.96)
          x.lineTo(cx + cell * 0.28, oy + cell * 0.96)
          x.lineTo(cx + cell * 0.3, oy + cell * 0.58)
          x.lineTo(headX + cell * 0.16, headY + cell * 0.03)
          x.closePath()
          x.fill()
        }
      }
    }
    return canvasTexture(c)
  })
}

export const crowd = defineTexture({ ...textures.crowd, create })

export default textures.crowd

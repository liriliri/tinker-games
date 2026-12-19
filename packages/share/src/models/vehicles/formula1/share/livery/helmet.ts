import { assets } from '../assets'
import {
  ctx2d,
  makeCanvas,
  type Canvas2D,
} from '../../../../../textures/share/canvas'
import type { Driver, Team } from '../types'
import * as THREE from 'three'

// Reserve the bottom strip for the helmet fin and chin bar.
export const HELMET_UV_SPARE = 0.06

const HELMET_BASES: readonly (readonly [string, string])[] = [
  ['#f2f4f7', '#101319'],
  ['#0b1d4d', '#f2c200'],
  ['#c81432', '#f2f4f7'],
  ['#f5f5f5', '#0aa3ff'],
  ['#111318', '#e8232a'],
  ['#0e6b4f', '#f5e400'],
  ['#e85d00', '#111318'],
  ['#5a2a8f', '#f2f4f7'],
]

function helmetTexture(
  team: Team,
  driver?: Driver,
): THREE.CanvasTexture<Canvas2D> {
  const key = `livery/helmet/${team.id}/${driver?.number ?? 0}`
  return assets.texture(key, () => {
    const W = 1024,
      H = 512
    const canvas = makeCanvas(W, H)
    const ctx = ctx2d(canvas)
    const n = driver?.number ?? 0
    const [base, second] = HELMET_BASES[n % HELMET_BASES.length]
    const X = (u: number): number => u * W,
      Y = (v: number): number => (1 - v) * H // v = 1 is the crown

    ctx.fillStyle = base
    ctx.fillRect(0, 0, W, H)

    ctx.fillStyle = second
    ctx.fillRect(0, 0, W, Y(0.885))
    ctx.fillStyle = team.accent
    ctx.fillRect(0, Y(0.885), W, Y(0.8) - Y(0.885))
    ctx.fillStyle = base
    ctx.fillRect(0, Y(0.8), W, Y(0.775) - Y(0.8))

    for (const c of [0.13, 0.87]) {
      ctx.fillStyle = team.accent
      ctx.beginPath()
      ctx.moveTo(X(c - 0.085), Y(0.79))
      ctx.lineTo(X(c + 0.085), Y(0.79))
      ctx.lineTo(X(c + 0.028), Y(0.33))
      ctx.lineTo(X(c - 0.028), Y(0.33))
      ctx.closePath()
      ctx.fill()
    }

    ctx.fillStyle = '#0a0c10'
    ctx.beginPath()
    ctx.roundRect(X(0.235), Y(0.665), X(0.53), Y(0.235) - Y(0.665), 26)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255,255,255,0.16)'
    ctx.lineWidth = 4
    ctx.stroke()

    const vg = ctx.createLinearGradient(0, Y(0.6), 0, Y(0.38))
    vg.addColorStop(0, '#182a3c')
    vg.addColorStop(0.55, '#0d1620')
    vg.addColorStop(1, '#060a10')
    ctx.fillStyle = vg
    ctx.beginPath()
    ctx.roundRect(X(0.325), Y(0.605), X(0.35), Y(0.375) - Y(0.605), 16)
    ctx.fill()
    ctx.fillStyle = 'rgba(240,244,248,0.55)'
    for (const t of [0.345, 0.362])
      ctx.fillRect(X(t), Y(0.6), X(0.008), Y(0.39) - Y(0.6))

    ctx.fillStyle = second
    ctx.fillRect(X(0.25), Y(0.235), X(0.5), Y(0.115) - Y(0.235))
    ctx.fillStyle = base
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.letterSpacing = `${H * 0.012}px`
    ctx.font = `900 ${H * 0.052}px "Helvetica Neue", Helvetica, Arial, sans-serif`
    ctx.fillText(driver?.code ?? team.short, X(0.5), (Y(0.235) + Y(0.115)) / 2)

    ctx.fillStyle = base
    ctx.font = `900 ${H * 0.075}px "Helvetica Neue", Helvetica, Arial, sans-serif`
    ctx.fillText(String(n), X(0.5), Y(0.952))

    ctx.fillStyle = second
    ctx.fillRect(0, Y(HELMET_UV_SPARE), W, H - Y(HELMET_UV_SPARE))

    const tex = new THREE.CanvasTexture<Canvas2D>(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.wrapS = THREE.RepeatWrapping
    tex.wrapT = THREE.ClampToEdgeWrapping
    tex.anisotropy = 16
    tex.minFilter = THREE.LinearMipmapLinearFilter
    tex.needsUpdate = true
    return tex
  })
}

export function createHelmetMaterial(
  team: Team,
  driver?: Driver,
): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    map: helmetTexture(team, driver),
    roughness: 0.34,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.055,
    envMapIntensity: 1.0,
  })
}

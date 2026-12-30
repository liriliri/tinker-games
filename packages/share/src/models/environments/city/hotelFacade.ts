import * as THREE from 'three'
import { drawCanvasTexture } from '../../../lib/textures/canvas'
import { makeRng } from '../../../lib/textures/noise'

// Atlas rectangles use canvas pixels, with a white margin at UV (0,0).
function region(x: number, y: number, w: number, h: number) {
  return {
    uv: [w / 1024, h / 1024] as [number, number],
    uvo: [x / 1024, 1 - (y + h) / 1024] as [number, number],
  }
}
export const facade = {
  pane: (i: number) => region(i * 256 + 8, 8, 240, 304),
  sign: region(0, 350, 1024, 130),
  wall: (floors: number) => region(6, 516, 500, Math.min(372, floors * 36)),
  paving: region(518, 518, 500, 372),
  cloth: region(3, 917, 378, 70),
  glass: region(404, 917, 376, 70),
  vent: region(805, 917, 214, 70),
}

export function hotelRoughness() {
  return drawCanvasTexture(
    'env/hotelRoughness',
    256,
    256,
    (ctx) => {
      ctx.scale(0.25, 0.25)
      ctx.fillStyle = '#aaa'
      ctx.fillRect(0, 0, 1024, 1024)
      ctx.fillStyle = '#484848'
      ctx.fillRect(0, 0, 1024, 336)
      ctx.fillRect(400, 912, 384, 80)
      ctx.fillStyle = '#ddd'
      ctx.fillRect(0, 512, 1024, 384)
      ctx.fillRect(0, 912, 384, 80)
    },
    { srgb: false, wrapS: THREE.ClampToEdgeWrapping },
  )
}

export function hotelTexture() {
  return drawCanvasTexture(
    'env/hotelFacade',
    1024,
    1024,
    (ctx, w, h) => {
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, w, h)
      for (let i = 0; i < 4; i++) {
        const x = i * 256
        const reflection = ctx.createLinearGradient(0, 8, 0, 328)
        reflection.addColorStop(0, '#27303b')
        reflection.addColorStop(0.26, '#8097a3')
        reflection.addColorStop(0.56, '#455869')
        reflection.addColorStop(1, '#202936')
        ctx.fillStyle = reflection
        ctx.fillRect(x, 0, 256, 336)
        // Sky reflections over the darker silhouette of distant buildings.
        for (let j = 0; j < 16; j++) {
          const top = 164 + Math.sin(j * 4.7 + i) * 17
          ctx.fillStyle = 'rgba(19,33,43,0.32)'
          ctx.fillRect(x + j * 16, top, 16, 245 - top)
          ctx.fillStyle = 'rgba(255,239,193,0.25)'
          ctx.fillRect(x + j * 16 + 3, top + 7, 7, 3)
        }
        ctx.fillStyle = 'rgba(221,242,255,0.12)'
        ctx.beginPath()
        ctx.moveTo(x + 12, 175)
        ctx.lineTo(x + 155, 12)
        ctx.lineTo(x + 211, 12)
        ctx.lineTo(x + 68, 175)
        ctx.fill()
        for (const side of [-1, 1]) {
          const folds = side < 0 ? [4, 7, 3, 5][i] : [6, 3, 5, 2][i]
          for (let j = 0; j < folds; j++) {
            const left = x + (side < 0 ? j * 12 : 244 - j * 12)
            const cloth = ctx.createLinearGradient(left, 0, left + 12, 0)
            cloth.addColorStop(0, '#665f59')
            cloth.addColorStop(0.6, '#b6ac98')
            cloth.addColorStop(1, '#918a7e')
            ctx.fillStyle = cloth
            ctx.fillRect(left, 0, 12, 336)
          }
        }
        ctx.fillStyle = 'rgba(183,212,237,.15)'
        ctx.fillRect(x, 0, 256, 142)
        ctx.fillStyle = '#342b29'
        ctx.fillRect(x + 125, 0, 6, 336)
        ctx.fillRect(x, 0, 256, 10)
        ctx.fillRect(x, 318, 256, 18)
        if (i === 1 || i === 3) {
          ctx.fillStyle = '#ffdda1'
          const glow = ctx.createRadialGradient(x + 126, 84, 2, x + 126, 84, 70)
          glow.addColorStop(0, 'rgba(255,208,136,0.54)')
          glow.addColorStop(1, 'rgba(255,208,136,0)')
          ctx.fillStyle = glow
          ctx.fillRect(x + 56, 14, 140, 140)
          ctx.fillStyle = '#ffebbe'
          ctx.fillRect(x + 100, 80, 53, 4)
        }
      }
      // Recess shadow from the lintel and side reveals.
      for (let i = 0; i < 4; i++) {
        const shadow = ctx.createLinearGradient(0, 8, 0, 120)
        shadow.addColorStop(0, 'rgba(20,16,14,0.62)')
        shadow.addColorStop(1, 'rgba(20,16,14,0)')
        ctx.fillStyle = shadow
        ctx.fillRect(i * 256, 8, 256, 112)
        for (const x of [i * 256, i * 256 + 256]) {
          const edge = ctx.createLinearGradient(
            x,
            0,
            x + (x === i * 256 ? 28 : -28),
            0,
          )
          edge.addColorStop(0, 'rgba(18,16,15,0.54)')
          edge.addColorStop(1, 'rgba(18,16,15,0)')
          ctx.fillStyle = edge
          ctx.fillRect(i * 256, 0, 256, 336)
        }
      }
      ctx.fillStyle = '#56212a'
      ctx.fillRect(0, 350, w, 130)
      ctx.fillStyle = '#fce1aa'
      ctx.textAlign = 'center'
      ctx.font = '60px Georgia, serif'
      ctx.fillText('H Ô T E L   B E L L E V U E', 512, 436)
      ctx.fillRect(30, 361, 964, 3)
      ctx.fillRect(30, 466, 964, 3)
      const rng = makeRng(4521)
      // Limestone courses and square terrace pavers. Keep them neutral so
      // the same texture can be tinted by every architectural palette.
      for (const wall of [true, false]) {
        const left = wall ? 0 : 512
        const tw = wall ? 64 : 32
        const th = wall ? 12 : 24
        ctx.fillStyle = wall ? '#bdbab6' : '#968e85'
        ctx.fillRect(left, 512, 512, 384)
        for (let y = 0; y < 384; y += th) {
          for (let x = 0; x < 512; x += tw) {
            const v = rng.int(wall ? 229 : 202, 251)
            ctx.fillStyle = `rgb(${v},${v - 2},${v - 5})`
            ctx.fillRect(left + x + 1, 512 + y + 1, tw - 1, th - 1)
            ctx.fillStyle = 'rgba(255,255,255,0.65)'
            ctx.fillRect(left + x + 1, 513 + y, tw - 1, 1)
          }
        }
      }
      ctx.fillStyle = 'rgba(77,60,40,0.15)'
      for (let i = 0; i < 14500; i++)
        ctx.fillRect(rng() * 1024, 512 + rng() * 383, rng() * 4 + 1, 1)
      // Woven awning stripes, tinted glazing and ventilation louvres.
      for (let i = 0; i < 16; i++) {
        const x = i * 24
        const fold = ctx.createLinearGradient(x, 0, x + 24, 0)
        fold.addColorStop(0, '#9b928a')
        fold.addColorStop(0.16, '#fefefe')
        fold.addColorStop(1, i % 2 ? '#ccc4b7' : '#ffffff')
        ctx.fillStyle = fold
        ctx.fillRect(x, 912, 24, 80)
      }
      const sky = ctx.createLinearGradient(0, 912, 0, 992)
      sky.addColorStop(0, '#859399')
      sky.addColorStop(0.28, '#f4fdff')
      sky.addColorStop(0.61, '#cedbe2')
      sky.addColorStop(0.63, '#788894')
      sky.addColorStop(1, '#b5baba')
      ctx.fillStyle = sky
      ctx.fillRect(400, 912, 384, 80)
      for (let i = 0; i < 12; i++) {
        ctx.fillStyle = '#536372'
        ctx.fillRect(400 + i * 32, 912, 2, 80)
      }
      ctx.fillStyle = '#32383c'
      ctx.fillRect(800, 912, 224, 80)
      for (let y = 916; y < 992; y += 8) {
        ctx.fillStyle = '#b9c2c3'
        ctx.fillRect(800, y, 224, 3)
      }
    },
    { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping },
  )
}

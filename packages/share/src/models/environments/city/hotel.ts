import * as THREE from 'three'
import { assets } from '../../../lib/models/assets'
import { drawCanvasTexture } from '../../../lib/textures/canvas'
import { Kit } from '../../../lib/models/kit'
import { defineProp } from '../../defineModel'
import models from './models'

export const hotelFootprint = { width: 42, depth: 22 }
const stone = 0xf2e3c9
const shade = 0xb59880
const bronze = 0x594337
const glass = 0x405565
const wine = 0x9e213d

// Four variations of recessed glazing share one sheet with the lobby sign.
// Plain surfaces sample the white margin at the origin.
function hotelTexture() {
  return drawCanvasTexture(
    'env/hotelFacade',
    1024,
    512,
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
          ctx.fillRect(x + 100, 80, 53, 4)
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
    },
    { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping },
  )
}

function pane(variant: number): {
  uv: [number, number]
  uvo: [number, number]
} {
  return {
    uv: [240 / 1024, 304 / 512],
    uvo: [(variant * 256 + 8) / 1024, 200 / 512],
  }
}

function terraceSet(k: Kit, x: number, y: number, z: number) {
  k.box(0.62, 0.07, 0.62, { x, y: y + 0.66, z, colour: 0xccad82 })
  k.box(0.11, 0.66, 0.11, { x, y: y + 0.33, z, colour: bronze })
  for (const side of [-1, 1]) {
    const seat = x + side * 0.72
    k.box(0.53, 0.12, 0.57, { x: seat, y: y + 0.42, z, colour: 0xbe966b })
    k.box(0.55, 0.54, 0.1, {
      x: seat,
      y: y + 0.7,
      z: z - 0.25,
      rx: -0.13,
      colour: 0x80523e,
    })
    for (const leg of [-0.2, 0.2])
      k.box(0.055, 0.4, 0.44, { x: seat + leg, y: y + 0.2, z, colour: bronze })
  }
}

function hotelGeometry() {
  const k = new Kit(0)
  // Recessed lobby and wraparound public terraces.
  k.box(40, 0.28, 21, { y: 0.14, colour: 0xcabca9 })
  k.box(36, 4.8, 16, { y: 2.66, z: -1, colour: glass })
  for (let x = -18; x <= 18; x += 3) {
    k.box(0.16, 4.67, 0.22, { x, y: 2.6, z: 7.05, colour: bronze })
    if (x % 6 === 0 && x !== 0)
      k.cyl(0.42, 4.68, 12, { x, y: 2.6, z: 9.45, colour: stone })
  }
  k.box(36, 0.15, 0.25, { y: 3.55, z: 7.1, colour: bronze })
  k.cyl(1.88, 3.2, 24, { y: 1.88, z: 7.6, colour: glass })
  k.cyl(2.03, 0.28, 24, { y: 3.57, z: 7.6, colour: bronze })
  for (const side of [-1, 1]) {
    k.box(2.7, 4.72, 16.5, { x: side * 16.7, y: 2.64, z: -1, colour: stone })
    k.box(0.16, 3.18, 0.16, {
      x: side * 1.23,
      y: 1.87,
      z: 9.05,
      colour: bronze,
    })
  }
  for (const y of [5.2, 10.65]) {
    k.box(40, 0.78, 20.9, { y, colour: stone })
    k.box(39.82, 0.8, 0.15, { y: y + 0.79, z: 10.26, colour: glass })
    k.box(40, 0.17, 0.36, { y: y + 1.24, z: 10.26, colour: stone })
    for (let x = -19.8; x <= 19.81; x += 3.96)
      k.box(0.22, 0.84, 0.31, { x, y: y + 0.79, z: 10.26, colour: stone })
  }
  k.box(36.8, 4.82, 17.6, { y: 7.94, z: -0.55, colour: glass })
  for (let i = -6; i <= 6; i++)
    k.box(0.21, 4.72, 0.35, { x: i * 3.04, y: 7.94, z: 8.36, colour: bronze })
  k.box(36.8, 0.15, 0.24, { y: 9.15, z: 8.3, colour: bronze })

  for (const side of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      k.box(0.21, 4.68, 0.16, {
        x: side * 18.4,
        y: 7.94,
        z: -8.8 + i * 3.3,
        colour: bronze,
      })
    }
    k.box(0.22, 0.15, 17.6, {
      x: side * 18.4,
      y: 9.15,
      z: -0.55,
      colour: bronze,
    })
    for (let i = 0; i < 5; i++) {
      k.box(0.08, 3.43, 3.06, {
        x: side * 18.42,
        y: 7.39,
        z: -7.15 + i * 3.3,
        ...pane(i % 4),
      })
    }
    for (const y of [5.2, 10.65]) {
      k.box(0.18, 0.8, 20.4, { x: side * 19.87, y: y + 0.79, colour: glass })
      k.box(0.34, 0.17, 20.32, { x: side * 19.83, y: y + 1.24, colour: stone })
      for (let i = -2; i <= 2; i++)
        k.box(0.28, 0.83, 0.2, {
          x: side * 19.84,
          y: y + 0.79,
          z: i * 4,
          colour: stone,
        })
    }
  }
  // Bronze porte-cochère, gilt lettering and clipped entry planters.
  k.box(10.8, 0.3, 3.72, { y: 4.2, z: 8.83, colour: bronze })
  k.box(10.9, 0.08, 3.76, { y: 4.37, z: 8.83, colour: 0xc7a272 })
  k.box(8.8, 1.07, 0.14, {
    y: 5.12,
    z: 10.5,
    uv: [1, 130 / 512],
    uvo: [0, 32 / 512],
  })
  for (const side of [-1, 1]) {
    k.cyl(0.17, 3.8, 12, { x: side * 4.85, y: 2.18, z: 10.04, colour: bronze })
    for (const offset of [3.2, 9.2, 14.7]) {
      const x = side * offset
      k.cyl(0.58, 0.83, 10, { x, y: 0.69, z: 9.6, r2: 0.42, colour: 0xb69271 })
      k.sph(0.7, 8, { x, y: 1.56, z: 9.6, colour: 0x416249 })
    }
  }
  for (let i = 0; i < 12; i++) {
    const x = (i - 5.5) * 3.04
    k.box(2.85, 3.44, 0.07, { x, y: 7.39, z: 8.27, ...pane(i % 4) })
    if (i > 0 && i < 11)
      k.box(2.78, 3.12, 0.08, {
        x: (i - 5.5) * 3,
        y: 1.89,
        z: 7.02,
        ...pane((i + 2) % 4),
      })
  }
  // Three stepped wings, with deep reveals between private balconies.
  for (let wing = -1; wing <= 1; wing++) {
    const x = wing * 12
    const front = 5.65 - wing * 0.72
    const floors = wing === -1 ? 4 : 5
    const height = floors * 3.28
    k.box(12, height, front + 9, {
      x,
      y: 11 + height / 2,
      z: (front - 9) / 2,
      colour: shade,
    })
    for (let row = 0; row < floors; row++) {
      const y = 11 + row * 3.28
      k.box(11.98, 0.27, 2.67, {
        x,
        y: y + 0.14,
        z: front + 1.29,
        colour: stone,
      })
      for (const dy of [0.48, 1.27])
        k.box(11.94, 0.075, 0.08, {
          x,
          y: y + dy,
          z: front + 2.46,
          colour: bronze,
        })
      for (let i = 0; i < 4; i++) {
        const post = x - 5.9 + (i * 11.8) / 3
        k.box(0.19, 3.13, 2.38, {
          x: post,
          y: y + 1.83,
          z: front + 1.15,
          colour: stone,
        })
        if (i === 3) continue
        const room = post + 11.8 / 6
        terraceSet(k, room, y + 0.275, front + 1.48)
        for (const dx of [-1.78, 1.78])
          k.box(0.065, 1.01, 0.075, {
            x: room + dx,
            y: y + 0.78,
            z: front + 2.46,
            colour: bronze,
          })
        k.box(2.94, 2.63, 0.15, {
          x: room,
          y: y + 1.59,
          z: front + 0.06,
          ...pane((row + i + wing + 1) % 4),
        })
        k.box(0.08, 2.6, 0.12, {
          x: room,
          y: y + 1.59,
          z: front + 0.16,
          colour: bronze,
        })
        k.box(3.52, 0.13, 1.29, {
          x: room,
          y: y + 2.94,
          z: front + 0.75,
          rx: 0.19,
          colour: wine,
        })
        k.box(3.53, 0.16, 0.1, {
          x: room,
          y: y + 2.77,
          z: front + 1.38,
          colour: wine,
        })
        k.box(3.54, 0.04, 0.105, {
          x: room,
          y: y + 2.68,
          z: front + 1.38,
          colour: stone,
        })
        k.box(0.06, 1, 0.065, {
          x: room,
          y: y + 0.77,
          z: front + 2.46,
          colour: bronze,
        })
        k.box(2.55, 1.93, 0.12, {
          x: room,
          y: y + 1.81,
          z: -9.04,
          ...pane((row + i) % 4),
        })
      }
    }
    if (wing !== 0) {
      for (let row = 0; row < floors; row++) {
        for (const z of [-6, -2, 2]) {
          k.box(0.17, 1.95, 2.14, {
            x: wing * 18,
            y: 12.8 + row * 3.28,
            z,
            ...pane(row % 4),
          })
          k.box(0.42, 0.12, 2.4, {
            x: wing * 18,
            y: 11.8 + row * 3.28,
            z,
            colour: stone,
          })
        }
      }
    }
    const roof = 11 + height
    k.box(12, 0.52, front + 12, {
      x,
      y: roof + 0.25,
      z: (front - 6.8) / 2,
      colour: stone,
    })
    k.box(11.96, 0.78, 0.18, {
      x,
      y: roof + 0.89,
      z: front + 2.48,
      colour: glass,
    })
    k.box(12, 0.18, 0.38, { x, y: roof + 1.32, z: front + 2.48, colour: stone })
    for (const dx of [-5.85, -2, 2, 5.85])
      k.box(0.2, 0.81, 0.29, {
        x: x + dx,
        y: roof + 0.9,
        z: front + 2.48,
        colour: stone,
      })
    for (const dx of [-3.7, 3.7]) {
      k.box(3.8, 0.58, 1.15, {
        x: x + dx,
        y: roof + 0.8,
        z: front + 1.3,
        colour: stone,
      })
      for (let i = -2; i <= 2; i++) {
        k.sph(0.58, 7, {
          x: x + dx + i * 0.65,
          y: roof + 1.56 + (i % 2) * 0.09,
          z: front + 1.3,
          colour: i % 2 ? 0x486137 : 0x567747,
        })
      }
      k.box(3.66, 0.65, 1.04, {
        x: x + dx,
        y: roof + 1.32,
        z: front + 1.3,
        colour: 0x436040,
      })
    }
  }
  k.box(13, 3.15, 8, { x: 6, y: 29.42, z: -2, colour: glass })
  k.box(14.4, 0.73, 9.45, { x: 6, y: 31.18, z: -2, colour: stone })
  for (let i = 0; i <= 5; i++) {
    k.box(0.12, 2.94, 0.14, {
      x: -0.45 + i * 2.58,
      y: 29.36,
      z: 2.04,
      colour: bronze,
    })
  }
  for (const x of [-15, -9, 0, 12]) {
    const y = 11 + (x < 0 ? 4 : 5) * 3.28 + 0.51
    terraceSet(k, x, y, 4.12)
    k.cyl(0.07, 2.5, 8, { x, y: y + 1.25, z: 3.2, colour: bronze })
    k.cyl(0.15, 0.62, 8, { x, y: y + 2.67, z: 3.2, r2: 2.65, colour: wine })
  }
  return k.build()
}

export const hotel = defineProp(models.hotel, {
  geometryKey: 'env/circuitHotel',
  materialKey: 'env/circuitHotelMat',
  build: hotelGeometry,
  surface: () =>
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: assets.texture('env/hotelFacade', hotelTexture),
      roughness: 0.68,
    }),
})

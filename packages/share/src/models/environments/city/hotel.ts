import * as THREE from 'three'
import { assets } from '../../../lib/models/assets'
import { facade, hotelTexture, hotelRoughness } from './hotelFacade'
import { makeRng } from '../../../lib/textures/noise'
import { DETAIL_PARAMETERS, type DetailLevel } from '../../../lib/models/detail'
import { Kit } from '../../../lib/models/kit'
import { defineProp } from '../../defineModel'
import models from './models'

export const hotelFootprint = { width: 42, depth: 22 }
const palettes = [
  {
    name: 'Ivory & Burgundy',
    stone: 0xf2e3c9,
    shade: 0xb59880,
    bronze: 0x594337,
    glass: 0x405565,
    awning: 0x9e213d,
    wood: 0xbe966b,
  },
  {
    name: 'Alpine Pine',
    stone: 0xc6d2bf,
    shade: 0x64796a,
    bronze: 0x2b423b,
    glass: 0x344e4b,
    awning: 0x17604e,
    wood: 0xd3a572,
  },
  {
    name: 'Riviera Blue',
    stone: 0xf4f7f6,
    shade: 0x99b8cf,
    bronze: 0x344c66,
    glass: 0x376988,
    awning: 0x205495,
    wood: 0xadc7da,
  },
  {
    name: 'Desert Clay',
    stone: 0xe3ab7d,
    shade: 0x995441,
    bronze: 0x613632,
    glass: 0x494654,
    awning: 0xffdfaa,
    wood: 0x844c39,
  },
  {
    name: 'Graphite & Brass',
    stone: 0x484f5a,
    shade: 0x282e37,
    bronze: 0xc79e63,
    glass: 0x263848,
    awning: 0xe0b36c,
    wood: 0x99734b,
  },
  {
    name: 'Coral & Turquoise',
    stone: 0xf3b5a4,
    shade: 0xb76c63,
    bronze: 0x3b5458,
    glass: 0x356368,
    awning: 0x118781,
    wood: 0xffdfbc,
  },
] as const
type HotelPalette = (typeof palettes)[number]
export const hotelPaletteCount = palettes.length

function terraceSet(
  k: Kit,
  { wood, bronze }: HotelPalette,
  x: number,
  y: number,
  z: number,
) {
  k.box(0.62, 0.07, 0.62, { x, y: y + 0.66, z, colour: 0xccad82 })
  k.box(0.11, 0.66, 0.11, { x, y: y + 0.33, z, colour: bronze })
  for (const side of [-1, 1]) {
    const seat = x + side * 0.72
    k.box(0.53, 0.12, 0.57, { x: seat, y: y + 0.42, z, colour: wood })
    k.box(0.55, 0.54, 0.1, {
      x: seat,
      y: y + 0.7,
      z: z - 0.25,
      rx: -0.13,
      colour: wood,
    })
    for (const leg of [-0.2, 0.2])
      k.box(0.055, 0.4, 0.44, { x: seat + leg, y: y + 0.2, z, colour: bronze })
  }
}

// Left, centre and right wings share the same street-level podium.
const profiles = [
  {
    name: 'Bellevue',
    floors: [4, 5, 5],
    fronts: [6.37, 5.65, 4.93],
  },
  {
    name: 'Twin Towers',
    floors: [8, 2, 8],
    fronts: [5.8, 3.8, 5.8],
  },
  {
    name: 'Central Tower',
    floors: [3, 10, 3],
    fronts: [4.4, 6.6, 4.4],
  },
  {
    name: 'Cascading Terraces',
    floors: [8, 5, 2],
    fronts: [3.9, 5.25, 6.6],
  },
] as const
export const hotelKindCount = profiles.length
const floorHeight = 3.28

function glazedPavilion(
  k: Kit,
  { glass, stone, bronze }: HotelPalette,
  x: number,
  y: number,
  width: number,
  depth: number,
  low: boolean,
) {
  const z = -2
  k.box(width, 3.15, depth, {
    x,
    y: y + 1.55,
    z,
    colour: glass,
    ...facade.glass,
  })
  k.box(width + 1.2, 0.7, depth + 1.2, { x, y: y + 3.38, z, colour: stone })
  // Paired rooftop condensers with slatted intakes and fan housings.
  if (depth >= 7) {
    for (const side of [-1, 1]) {
      const cx = x + side * 1.48
      k.box(2.4, 0.98, 1.75, {
        x: cx,
        y: y + 4.2,
        z: z - 1.5,
        colour: 0xb5b7b4,
      })
      if (low) continue
      k.box(2.16, 0.69, 0.05, {
        x: cx,
        y: y + 4.2,
        z: z - 0.61,
        ...facade.vent,
      })
      k.cyl(0.7, 0.09, 16, { x: cx, y: y + 4.72, z: z - 1.5, colour: 0x343e43 })
      k.cyl(0.21, 0.1, 10, { x: cx, y: y + 4.78, z: z - 1.5, colour: 0x8f989b })
      for (let i = 0; i < 4; i++)
        k.box(1.32, 0.035, 0.045, {
          x: cx,
          y: y + 4.79,
          z: z - 1.5,
          ry: (i * Math.PI) / 4,
          colour: 0x8b9395,
        })
    }
  }
  if (low) return
  const bays = Math.ceil(width / 2.6)
  for (const side of [-1, 1]) {
    for (let i = 0; i <= bays; i++) {
      k.box(0.12, 3, 0.14, {
        x: x + (i / bays - 0.5) * (width - 0.12),
        y: y + 1.5,
        z: z + (side * depth) / 2,
        colour: bronze,
      })
    }
  }
}

function flatWindows(
  k: Kit,
  room: number,
  y: number,
  front: number,
  variant: number,
  rear = variant,
) {
  k.add(new THREE.PlaneGeometry(2.94, 2.63), {
    x: room,
    y: y + 1.59,
    z: front + 0.08,
    ...facade.pane(variant),
    dispose: true,
  })
  k.add(new THREE.PlaneGeometry(2.55, 1.93), {
    x: room,
    y: y + 1.81,
    z: -9.06,
    ry: Math.PI,
    ...facade.pane(rear),
    dispose: true,
  })
}

interface HotelOptions {
  kind?: number
  palette?: number
  detail?: DetailLevel
}

export function hotelGeometry(
  kind = 0,
  palette = 0,
  detail: HotelOptions['detail'] = 'high',
) {
  const low = detail === 'low'
  const high = detail === 'high'
  const colors = palettes[palette] ?? palettes[0]
  const { stone, shade, bronze, glass, awning } = colors
  const profile = profiles[kind] ?? profiles[0]
  const k = new Kit(0)
  const rooms = makeRng(701 + kind)
  // Recessed lobby and wraparound public terraces.
  k.box(40, 0.28, 21, { y: 0.14, colour: 0xcabca9, ...facade.paving })
  k.box(36, 4.8, 16, { y: 2.66, z: -1, colour: glass, ...facade.glass })
  if (low) {
    k.box(36.8, 4.82, 17.6, {
      y: 7.94,
      z: -0.55,
      colour: glass,
      ...facade.glass,
    })
    for (const y of [5.2, 10.65]) {
      k.box(40, 0.78, 20.9, { y, colour: stone })
      k.box(40, 0.85, 0.16, { y: y + 0.8, z: 10.26, colour: glass })
    }
    for (let i = 0; i < 12; i++) {
      const x = (i - 5.5) * 3.04
      k.add(new THREE.PlaneGeometry(2.85, 3.44), {
        x,
        y: 7.39,
        z: 8.31,
        ...facade.pane(i % 4),
        dispose: true,
      })
      if (i > 0 && i < 11)
        k.add(new THREE.PlaneGeometry(2.78, 3.12), {
          x,
          y: 1.89,
          z: 7.06,
          ...facade.pane((i + 2) % 4),
          dispose: true,
        })
    }
    for (const x of [-18, -12, -6, 6, 12, 18])
      k.box(0.7, 4.68, 0.7, { x, y: 2.6, z: 9.45, colour: stone })
  } else {
    for (let x = -18; x <= 18; x += 3) {
      k.box(0.16, 4.67, 0.22, { x, y: 2.6, z: 7.05, colour: bronze })
      if (x % 6 === 0 && x !== 0)
        k.cyl(0.42, 4.68, 12, { x, y: 2.6, z: 9.45, colour: stone })
    }
    k.box(36, 0.15, 0.25, { y: 3.55, z: 7.1, colour: bronze })
    k.cyl(1.88, 3.2, 24, { y: 1.88, z: 7.6, colour: glass, ...facade.glass })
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
      k.box(39.82, 0.8, 0.15, {
        y: y + 0.79,
        z: 10.26,
        colour: glass,
        ...facade.glass,
      })
      k.box(40, 0.17, 0.36, { y: y + 1.24, z: 10.26, colour: stone })
      for (let x = -19.8; x <= 19.81; x += 3.96)
        k.box(0.22, 0.84, 0.31, { x, y: y + 0.79, z: 10.26, colour: stone })
    }
    k.box(36.8, 4.82, 17.6, {
      y: 7.94,
      z: -0.55,
      colour: glass,
      ...facade.glass,
    })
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
          ...facade.pane(i % 4),
        })
      }
      for (const y of [5.2, 10.65]) {
        k.box(0.18, 0.8, 20.4, {
          x: side * 19.87,
          y: y + 0.79,
          colour: glass,
          ...facade.glass,
        })
        k.box(0.34, 0.17, 20.32, {
          x: side * 19.83,
          y: y + 1.24,
          colour: stone,
        })
        for (let i = -2; i <= 2; i++)
          k.box(0.28, 0.83, 0.2, {
            x: side * 19.84,
            y: y + 0.79,
            z: i * 4,
            colour: stone,
          })
      }
    }
  }
  // Bronze porte-cochère, gilt lettering and clipped entry planters.
  k.box(10.8, 0.3, 3.72, { y: 4.2, z: 8.83, colour: bronze })
  k.box(10.9, 0.08, 3.76, { y: 4.37, z: 8.83, colour: 0xc7a272 })
  k.box(8.8, 1.07, 0.14, {
    y: 5.12,
    z: 10.5,
    ...facade.sign,
  })
  if (!low) {
    k.box(4.5, 0.03, 1.18, { y: 0.298, z: 9.87, colour: awning })
    if (high)
      for (let i = -4; i <= 4; i++) {
        k.cyl(0.115, 0.05, 8, {
          x: i * 1.08,
          y: 4.04,
          z: 10.32,
          colour: 0xffe5b2,
        })
      }
    for (const side of [-1, 1]) {
      for (const y of [0.54, 3.8])
        k.cyl(0.24, 0.16, 12, { x: side * 4.85, y, z: 10.04, colour: 0xc7a272 })
      k.cyl(0.17, 3.8, 12, {
        x: side * 4.85,
        y: 2.18,
        z: 10.04,
        colour: bronze,
      })
      for (const offset of [3.2, 9.2, 14.7]) {
        const x = side * offset
        k.cyl(0.58, 0.83, 10, {
          x,
          y: 0.69,
          z: 9.6,
          r2: 0.42,
          colour: 0xb69271,
        })
        k.sph(0.7, high ? 8 : 4, { x, y: 1.56, z: 9.6, colour: 0x416249 })
      }
    }
    for (let i = 0; i < 12; i++) {
      const x = (i - 5.5) * 3.04
      k.box(2.85, 3.44, 0.07, { x, y: 7.39, z: 8.27, ...facade.pane(i % 4) })
      if (i > 0 && i < 11)
        k.box(2.78, 3.12, 0.08, {
          x: (i - 5.5) * 3,
          y: 1.89,
          z: 7.02,
          ...facade.pane(rooms.int(0, 3)),
        })
    }
  }
  // Three stepped wings, with deep reveals between private balconies.
  for (let wing = -1; wing <= 1; wing++) {
    const x = wing * 12
    const front = profile.fronts[wing + 1]
    const floors = profile.floors[wing + 1]
    const height = floors * floorHeight
    k.box(12, height, front + 9, {
      x,
      y: 11 + height / 2,
      z: (front - 9) / 2,
      colour: shade,
      ...facade.wall(floors),
    })
    if (!high) {
      // Run each divider through the whole stack instead of rebuilding it per floor.
      for (let i = 0; i < 4; i++)
        k.box(0.19, height, 2.38, {
          x: x - 5.9 + (i * 11.8) / 3,
          y: 11 + height / 2,
          z: front + 1.15,
          colour: stone,
        })
    }
    for (let row = 0; row < floors; row++) {
      const y = 11 + row * floorHeight
      k.box(11.98, 0.27, 2.67, {
        x,
        y: y + 0.14,
        z: front + 1.29,
        colour: stone,
      })
      if (low) {
        // Flat panes and a continuous awning retain the floor rhythm at distance.
        k.box(11.9, 0.16, 1.35, {
          x,
          y: y + 2.9,
          z: front + 0.72,
          colour: awning,
          ...facade.cloth,
        })
        k.box(11.94, 0.14, 0.1, {
          x,
          y: y + 1.27,
          z: front + 2.46,
          colour: bronze,
        })
        for (let i = -1; i <= 1; i++) {
          const room = x + i * 3.93
          flatWindows(k, room, y, front, (row + i + 1) % 4)
        }
        continue
      }
      for (const dy of [0.48, 1.27])
        k.box(11.94, 0.075, 0.08, {
          x,
          y: y + dy,
          z: front + 2.46,
          colour: bronze,
        })
      for (let i = 0; i < 4; i++) {
        const post = x - 5.9 + (i * 11.8) / 3
        if (high)
          k.box(0.19, 3.13, 2.38, {
            x: post,
            y: y + 1.83,
            z: front + 1.15,
            colour: stone,
          })
        if (i === 3) continue
        const room = post + 11.8 / 6
        // Occasional railing boxes break up the repeated room bays.
        if (rooms() < 0.27) {
          const bx = room + rooms.sign() * 0.98
          k.box(1.36, 0.3, 0.36, {
            x: bx,
            y: y + 1.05,
            z: front + 2.31,
            colour: bronze,
          })
          if (!high)
            k.box(1.34, 0.4, 0.43, {
              x: bx,
              y: y + 1.31,
              z: front + 2.33,
              colour: 0x4e7139,
            })
          else
            for (let n = -1; n <= 1; n++) {
              k.sph(0.265, 5, {
                x: bx + n * 0.42,
                y: y + 1.31,
                z: front + 2.33,
                colour: n ? 0x4e7139 : 0x708746,
              })
            }
        }
        // Keep the same window and planter sequence at both viewing distances.
        const variant = rooms.int(0, 3)
        if (!high) {
          flatWindows(k, room, y, front, variant, (row + i) % 4)
        } else {
          terraceSet(k, colors, room, y + 0.275, front + 1.48)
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
            ...facade.pane(variant),
          })
          k.box(0.08, 2.6, 0.12, {
            x: room,
            y: y + 1.59,
            z: front + 0.16,
            colour: bronze,
          })
        }
        k.box(3.52, 0.13, 1.29, {
          x: room,
          y: y + 2.94,
          z: front + 0.75,
          rx: 0.19,
          colour: awning,
          ...facade.cloth,
        })
        if (!high) continue
        k.box(3.53, 0.16, 0.1, {
          x: room,
          y: y + 2.77,
          z: front + 1.38,
          colour: awning,
          ...facade.cloth,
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
          ...facade.pane((row + i) % 4),
        })
      }
    }
    // Exposed side walls start above the neighbouring roof.
    for (const side of [-1, 1]) {
      const neighbour = profile.floors[wing + 1 + side] ?? 0
      for (let row: number = neighbour; row < floors; row++) {
        if (kind === 1 && neighbour && row === 6) continue
        for (const z of [-6, -2, 2]) {
          if (!high) {
            k.add(new THREE.PlaneGeometry(2.14, 1.95), {
              x: x + side * 6.08,
              y: 12.8 + row * floorHeight,
              z,
              ry: (side * Math.PI) / 2,
              ...facade.pane(row % 4),
              dispose: true,
            })
            continue
          }
          k.box(0.17, 1.95, 2.14, {
            x: x + side * 6,
            y: 12.8 + row * floorHeight,
            z,
            ...facade.pane(row % 4),
          })
          k.box(0.42, 0.12, 2.4, {
            x: x + side * 6,
            y: 11.8 + row * floorHeight,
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
    // A separate deck keeps the paving off the vertical fascia.
    k.add(new THREE.PlaneGeometry(11.92, front + 11.72), {
      x,
      y: roof + 0.525,
      z: (front - 6.8) / 2,
      rx: -Math.PI / 2,
      colour: stone,
      ...facade.paving,
      dispose: true,
    })
    k.box(11.98, 0.62, 0.22, { x, y: roof + 0.82, z: -9.2, colour: stone })
    if (wing !== 0)
      k.box(0.2, 0.62, front + 11.5, {
        x: x + wing * 5.86,
        y: roof + 0.82,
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
    if (low) {
      for (const dx of [-3.7, 3.7])
        k.box(3.7, 1.25, 1.08, {
          x: x + dx,
          y: roof + 1.15,
          z: front + 1.3,
          colour: 0x486137,
        })
      continue
    }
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
      if (high)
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
  const roofAt = (wing: number) =>
    11 + profile.floors[wing + 1] * floorHeight + 0.51
  if (kind === 1) {
    // A glazed skybridge between the two towers, clear of the lower terrace.
    const y = 11 + 6 * floorHeight
    k.box(12, 0.32, 6.4, { y: y + 0.16, z: -2, colour: stone })
    glazedPavilion(k, colors, 0, y + 0.32, 12, 5.2, low)
  } else if (kind === 2) {
    glazedPavilion(k, colors, 0, roofAt(0), 9, 8, low)
    k.cyl(0.12, 4.2, 8, { x: 2, y: roofAt(0) + 5.8, z: -3, colour: bronze })
  } else if (kind === 3) {
    glazedPavilion(k, colors, -12, roofAt(-1), 9, 7, low)
  } else {
    glazedPavilion(k, colors, 6, roofAt(0), 13, 8, low)
  }
  // A slatted lounge on the open roof, away from the penthouse or skybridge.
  const lounge = kind === 0 ? -1 : kind === 1 ? 0 : 1
  const cx = lounge * 12
  const deck = roofAt(lounge) + 0.015
  for (const side of [-1, 1]) {
    for (const z of [-6.5, -2.5])
      k.box(0.18, 2.72, 0.18, {
        x: cx + side * 3.45,
        y: deck + 1.36,
        z,
        colour: bronze,
      })
    k.box(0.2, 0.21, 4.65, {
      x: cx + side * 3.45,
      y: deck + 2.78,
      z: -4.5,
      colour: bronze,
    })
    if (high) terraceSet(k, colors, cx + side * 1.75, deck, -4.5)
  }
  if (low)
    k.box(7.6, 0.12, 4.68, {
      x: cx,
      y: deck + 2.94,
      z: -4.5,
      colour: colors.wood,
    })
  else
    for (let i = -5; i <= 5; i++)
      k.box(7.6, 0.12, 0.28, {
        x: cx,
        y: deck + 2.94,
        z: -4.5 + i * 0.44,
        colour: colors.wood,
      })
  for (const x of [-12, 0, 12]) {
    const wing = Math.round(x / 12)
    const y = roofAt(wing) + 0.015
    const z = profile.fronts[wing + 1] - 0.3
    if (high) terraceSet(k, colors, x, y, z)
    k.cyl(0.07, 2.5, 8, { x, y: y + 1.25, z: z + 0.92, colour: bronze })
    k.cyl(0.15, 0.62, 8, {
      x,
      y: y + 2.67,
      z: z + 0.92,
      r2: 2.65,
      colour: awning,
    })
  }
  return k.build()
}

export const hotel = defineProp<HotelOptions>(models.hotel, {
  parameters: {
    ...DETAIL_PARAMETERS,
    kind: {
      label: 'Hotel kind',
      initial: profiles[0].name,
      choices: Object.fromEntries(profiles.map(({ name }, i) => [name, i])),
    },
    palette: {
      label: 'Color palette',
      initial: palettes[0].name,
      choices: Object.fromEntries(palettes.map(({ name }, i) => [name, i])),
    },
  },
  geometryKey: ({ kind = 0, palette = 0, detail = 'high' }) =>
    `env/circuitHotel/${kind}/${palette}/${detail}`,
  materialKey: 'env/circuitHotelMat',
  build: ({ kind, palette, detail }) => hotelGeometry(kind, palette, detail),
  surface: () =>
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: assets.texture('env/hotelFacade', hotelTexture),
      roughness: 1,
      roughnessMap: assets.texture('env/hotelRoughness', hotelRoughness),
    }),
})

import * as THREE from 'three'
import { assets } from 'tinker-share/lib/models/assets'
import { createWoodlandMaterial } from './woodland.tsl'
import {
  broadleafTree,
  type BroadleafSpecies,
} from 'tinker-share/models/environments/vegetation/broadleafTree'
import { pineTreeGeometry } from 'tinker-share/models/environments/vegetation/pineTree'
import { ashShrubGeometry } from 'tinker-share/models/environments/vegetation/shrubs'
import { treeFoliage } from './trees'

const TILE_SIZE = 160
const VIEW_COLUMNS = 8
const VIEW_ROWS = 2
const ELEVATION_ANGLES = [0, 0.55] as const // horizon (0°) + elevated (~31.5°) ring, matching hotlap 8x2 layout

export function woodlandCanopy(
  kind: BroadleafSpecies | 'pine' | 'shrub',
  grove = true,
) {
  return assets.get(
    `env/woodland-canopy/${kind}/${grove ? 'grove' : 'tree'}`,
    () => {
      const model =
        kind === 'pine'
          ? pineTreeGeometry()
          : kind === 'shrub'
            ? ashShrubGeometry()
            : broadleafTree(kind)
      const { position, color } = model.near.leaves.attributes
      const canvas = document.createElement('canvas')
      canvas.width = TILE_SIZE * VIEW_COLUMNS
      canvas.height = TILE_SIZE * VIEW_ROWS
      const ctx = canvas.getContext('2d')!
      const source = treeFoliage(kind === 'shrub' ? 'ash' : kind).map!
        .image as HTMLCanvasElement
      const cards: {
        corners: THREE.Vector3[]
        centre: THREE.Vector3
        shade: number
      }[] = []
      const point = new THREE.Vector3()

      // The near model has six vertices per folded card. Flatten its two
      // panels for the canvas bake while keeping the full set of cards.
      for (let i = 0; i < position.count; i += 6) {
        const corners = [0, 2, 3, 5].map((j) =>
          new THREE.Vector3().fromBufferAttribute(position, i + j),
        )
        const centre = new THREE.Vector3()
        for (const corner of corners) centre.add(corner)
        centre.multiplyScalar(0.25)
        if (grove && kind === 'oak') {
          for (const corner of corners)
            corner.sub(centre).multiplyScalar(1.15).add(centre)
        }
        cards.push({ corners, centre, shade: color.getX(i) })
      }

      let top = -Infinity
      let bottom = Infinity
      let radius = 0
      for (let ci = 0; ci < cards.length; ci++) {
        const { corners } = cards[ci]
        for (let k = 0; k < corners.length; k++) {
          const p = corners[k]
          if (p.y > top) top = p.y
          if (p.y < bottom) bottom = p.y
          const r = Math.hypot(p.x, p.z)
          if (r > radius) radius = r
        }
      }
      const midY = (top + bottom) / 2
      const scale = (TILE_SIZE - 14) / Math.max(2 * radius, top - bottom)
      const right = new THREE.Vector3()
      const up = new THREE.Vector3()
      const view = new THREE.Vector3()
      const sorted = cards.slice()
      for (let row = 0; row < VIEW_ROWS; row++) {
        const elev = ELEVATION_ANGLES[row]
        const cosE = Math.cos(elev)
        const sinE = Math.sin(elev)
        const tileY = row * TILE_SIZE
        for (let col = 0; col < VIEW_COLUMNS; col++) {
          const angle = (col * Math.PI * 2) / VIEW_COLUMNS
          const sinA = Math.sin(angle)
          const cosA = Math.cos(angle)
          right.set(cosA, 0, -sinA)
          view.set(sinA * cosE, sinE, cosA * cosE)
          up.set(-sinA * sinE, cosE, -cosA * sinE)
          const tileX = col * TILE_SIZE
          sorted.sort((a, b) => a.centre.dot(view) - b.centre.dot(view))
          for (const {
            corners: [a, b, c],
            centre,
            shade,
          } of sorted) {
            const x = (p: THREE.Vector3) => p.dot(right) * scale
            const y = (p: THREE.Vector3) => -p.dot(up) * scale
            point.copy(b).sub(a)
            const dx = x(point) / source.width
            const dy = y(point) / source.width
            point.copy(c).sub(a)
            const ay = a.y - midY
            ctx.setTransform(
              dx,
              dy,
              x(point) / source.height,
              y(point) / source.height,
              tileX + TILE_SIZE / 2 + x(a),
              tileY +
                TILE_SIZE / 2 -
                (a.x * up.x + ay * up.y + a.z * up.z) * scale,
            )
            const height = THREE.MathUtils.clamp(
              (centre.y - bottom) / (top - bottom),
              0,
              1,
            )
            const interior = Math.hypot(centre.x, centre.z) / radius
            const light = 0.55 + height * 0.19 + interior * 0.15 + shade * 0.13
            ctx.filter = `brightness(${light.toFixed(3)})`
            ctx.drawImage(source, 0, 0)
          }
        }
      }
      const width = Math.ceil(radius * scale + 3) * 2
      const height = Math.ceil(((top - bottom) * scale) / 2 + 3) * 2
      const geometry = new THREE.PlaneGeometry(
        width / scale,
        height / scale,
      ).translate(0, (top + bottom) / 2, 0)
      const uv = geometry.attributes.uv
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(
          i,
          0.5 + ((uv.getX(i) - 0.5) * width) / TILE_SIZE,
          0.5 + ((uv.getY(i) - 0.5) * height) / TILE_SIZE,
        )
      }
      const map = new THREE.CanvasTexture(canvas)
      map.colorSpace = THREE.SRGBColorSpace
      map.anisotropy = 4
      const baseMat = new THREE.MeshStandardMaterial({
        map,
        alphaTest: kind === 'pine' ? 0.3 : 0.385,
        side: THREE.DoubleSide,
        color: 0xb8b8b8,
        roughness: 0.95,
      })
      const material = createWoodlandMaterial(baseMat)
      baseMat.dispose()
      return { geometry, material, map }
    },
    ({ geometry, material, map }) => {
      geometry.dispose()
      material.dispose()
      map.dispose()
    },
  )
}

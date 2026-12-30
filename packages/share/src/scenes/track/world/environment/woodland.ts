import * as THREE from 'three'
import { assets } from 'tinker-share/lib/models/assets'
import { mergeGeometries } from 'tinker-share/lib/models/geometry'
import {
  broadleafTree,
  type BroadleafSpecies,
} from 'tinker-share/models/environments/vegetation/broadleafTree'
import { pineTreeGeometry } from 'tinker-share/models/environments/vegetation/pineTree'
import { ashShrubGeometry } from 'tinker-share/models/environments/vegetation/shrubs'
import { aerialPerspective } from './foliage'
import { treeFoliage } from './trees'

const TILE_SIZE = 256

function canopyTileBounds(ctx: CanvasRenderingContext2D, tile: number) {
  const { data } = ctx.getImageData(tile * TILE_SIZE, 0, TILE_SIZE, TILE_SIZE)
  let left = TILE_SIZE
  let top = TILE_SIZE
  let right = 0
  let bottom = 0
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      if (data[(y * TILE_SIZE + x) * 4 + 3] === 0) continue
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x + 1)
      bottom = Math.max(bottom, y + 1)
    }
  }
  if (right <= left || bottom <= top) {
    return { left: 0, top: 0, right: TILE_SIZE, bottom: TILE_SIZE }
  }
  const padding = 4
  return {
    left: Math.max(0, left - padding),
    top: Math.max(0, top - padding),
    right: Math.min(TILE_SIZE, right + padding),
    bottom: Math.min(TILE_SIZE, bottom + padding),
  }
}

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
      const { position, color } = model.far.leaves.attributes
      const canvas = document.createElement('canvas')
      canvas.width = TILE_SIZE * 2
      canvas.height = TILE_SIZE
      const ctx = canvas.getContext('2d')!
      const source = treeFoliage(kind === 'shrub' ? 'ash' : kind).map!
        .image as HTMLCanvasElement
      const cards: {
        corners: THREE.Vector3[]
        centre: THREE.Vector3
        shade: number
      }[] = []
      const point = new THREE.Vector3()

      // Keep the fuller broadleaf silhouette used by the existing hillside groves.
      for (let i = 0; i < position.count; i += 4) {
        const corners = Array.from({ length: 4 }, (_, j) =>
          new THREE.Vector3().fromBufferAttribute(position, i + j),
        )
        const centre = new THREE.Vector3()
        for (const corner of corners) centre.add(corner)
        centre.multiplyScalar(0.25)
        if (grove && kind === 'oak') {
          for (const corner of corners)
            corner.sub(centre).multiplyScalar(1.85).add(centre)
        }
        cards.push({ corners, centre, shade: color.getX(i) })
      }

      const top = Math.max(
        ...cards.flatMap(({ corners }) => corners.map(({ y }) => y)),
      )
      const bottom = Math.min(
        ...cards.flatMap(({ corners }) => corners.map(({ y }) => y)),
      )
      const radius = Math.max(
        ...cards.flatMap(({ corners }) =>
          corners.map(({ x, z }) => Math.hypot(x, z)),
        ),
      )
      const scale = (TILE_SIZE - 12) / Math.max(2 * radius, top - bottom)
      const panels = [0, Math.PI / 2].map((angle, tile) => {
        const right = new THREE.Vector3(Math.cos(angle), 0, -Math.sin(angle))
        const view = new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle))
        const sorted = [...cards].sort(
          (a, b) => a.centre.dot(view) - b.centre.dot(view),
        )
        for (const {
          corners: [a, b, c],
          shade,
        } of sorted) {
          const x = (p: THREE.Vector3) => p.dot(right) * scale
          const y = (p: THREE.Vector3) => -p.y * scale
          point.copy(b).sub(a)
          const dx = x(point) / source.width
          const dy = y(point) / source.width
          point.copy(c).sub(a)
          ctx.setTransform(
            dx,
            dy,
            x(point) / source.height,
            y(point) / source.height,
            (tile + 0.5) * TILE_SIZE + x(a),
            TILE_SIZE / 2 + ((top + bottom) / 2 - a.y) * scale,
          )
          ctx.filter = `brightness(${(0.7 + shade * 0.3).toFixed(3)})`
          ctx.drawImage(source, 0, 0)
        }

        const bounds = canopyTileBounds(ctx, tile)
        const width = bounds.right - bounds.left
        const height = bounds.bottom - bounds.top
        const offset = (bounds.left + bounds.right - TILE_SIZE) / 2 / scale
        const y =
          (top + bottom) / 2 +
          (TILE_SIZE - bounds.top - bounds.bottom) / 2 / scale
        const panel = new THREE.PlaneGeometry(width / scale, height / scale)
          .rotateY(angle)
          .translate(right.x * offset, y, right.z * offset)
        const uv = panel.attributes.uv
        for (let i = 0; i < uv.count; i++) {
          const u =
            (tile * TILE_SIZE + bounds.left + uv.getX(i) * width) / canvas.width
          const v = 1 - (bounds.bottom - uv.getY(i) * height) / TILE_SIZE
          uv.setXY(i, u, v)
        }
        return panel
      })
      const geometry = mergeGeometries(panels)
      for (const panel of panels) panel.dispose()
      const map = new THREE.CanvasTexture(canvas)
      map.colorSpace = THREE.SRGBColorSpace
      map.anisotropy = 4
      const material = aerialPerspective(
        new THREE.MeshStandardMaterial({
          map,
          alphaTest: kind === 'pine' ? 0.3 : 0.385,
          side: THREE.DoubleSide,
          roughness: 0.95,
        }),
        { key: 'woodland-canopy' },
      )
      return { geometry, material, map }
    },
    ({ geometry, material, map }) => {
      geometry.dispose()
      material.dispose()
      map.dispose()
    },
  )
}

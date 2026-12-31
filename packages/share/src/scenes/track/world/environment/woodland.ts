import * as THREE from 'three'
import { assets } from 'tinker-share/lib/models/assets'
import { chainCompile } from 'tinker-share/lib/shaders/chainCompile'
import {
  broadleafTree,
  type BroadleafSpecies,
} from 'tinker-share/models/environments/vegetation/broadleafTree'
import { pineTreeGeometry } from 'tinker-share/models/environments/vegetation/pineTree'
import { ashShrubGeometry } from 'tinker-share/models/environments/vegetation/shrubs'
import { aerialPerspective } from './foliage'
import { treeFoliage } from './trees'

const TILE_SIZE = 144
const VIEW_COLUMNS = 4
const VIEW_ROWS = 2
const VIEW_COUNT = VIEW_COLUMNS * VIEW_ROWS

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
      for (let tile = 0; tile < VIEW_COUNT; tile++) {
        const angle = (tile * Math.PI * 2) / VIEW_COUNT
        const right = new THREE.Vector3(Math.cos(angle), 0, -Math.sin(angle))
        const view = new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle))
        const tileX = (tile % VIEW_COLUMNS) * TILE_SIZE
        const tileY = Math.floor(tile / VIEW_COLUMNS) * TILE_SIZE
        const sorted = [...cards].sort(
          (a, b) => a.centre.dot(view) - b.centre.dot(view),
        )
        for (const {
          corners: [a, b, c],
          centre,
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
            tileX + TILE_SIZE / 2 + x(a),
            tileY + TILE_SIZE / 2 + ((top + bottom) / 2 - a.y) * scale,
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
      const material = aerialPerspective(
        new THREE.MeshStandardMaterial({
          map,
          alphaTest: kind === 'pine' ? 0.3 : 0.385,
          side: THREE.DoubleSide,
          color: 0xb8b8b8,
          roughness: 0.95,
        }),
        { key: 'woodland-canopy' },
      )
      material.userData.woodlandAtlas = true
      chainCompile(material, 'woodland-canopy-impostor', (shader) => {
        const viewVarying = 'varying vec3 vCanopyViewBlend;'
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', `#include <common>\n${viewVarying}`)
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
  mat4 treeWorld = modelMatrix;
  #ifdef USE_INSTANCING
    treeWorld = modelMatrix * instanceMatrix;
  #endif
  vec3 toCamera = cameraPosition - treeWorld[3].xyz;
  vec2 localView = vec2(dot(toCamera, normalize(treeWorld[0].xyz)),
                        dot(toCamera, normalize(treeWorld[2].xyz)));
  vec2 heading = length(localView) > 0.001 ? normalize(localView) : vec2(0.0, 1.0);
  transformed.xz = vec2(heading.y, -heading.x) * position.x;
  float azimuth = atan(heading.x, heading.y);
  float frame = azimuth * ${VIEW_COUNT.toFixed(1)} / 6.2831853;
  float current = mod(floor(frame), ${VIEW_COUNT.toFixed(1)});
  float next = mod(current + 1.0, ${VIEW_COUNT.toFixed(1)});
  vec2 grid = vec2(${VIEW_COLUMNS.toFixed(1)}, ${VIEW_ROWS.toFixed(1)});
  vec2 tile = vec2(mod(current, grid.x), grid.y - 1.0 - floor(current / grid.x));
  vec2 nextTile = vec2(mod(next, grid.x), grid.y - 1.0 - floor(next / grid.x));
  vCanopyViewBlend = vec3((nextTile - tile) / grid, fract(frame));
  vMapUv = (vMapUv + tile) / grid;`,
          )
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\n${viewVarying}`)
          .replace(
            '#include <map_fragment>',
            `vec4 canopyA = texture2D(map, vMapUv);
  vec4 canopyB = texture2D(map, vMapUv + vCanopyViewBlend.xy);
  // Blend covered pixels so transparent atlas borders cannot darken the crown.
  float canopyAlpha = mix(canopyA.a, canopyB.a, vCanopyViewBlend.z);
  vec3 canopyColor = mix(canopyA.rgb * canopyA.a, canopyB.rgb * canopyB.a,
                        vCanopyViewBlend.z);
  diffuseColor *= vec4(canopyColor / max(canopyAlpha, 0.0001), canopyAlpha);`,
          )
          .replace(
            '#include <normal_fragment_begin>',
            `#include <normal_fragment_begin>
  // The snapshot already contains shading within the crown.
  vec3 canopyUp = normalize(mat3(viewMatrix) * vec3(0.0, 1.0, 0.0));
  normal = normalize(mix(vec3(0.0, 0.0, 1.0), canopyUp, 0.65));`,
          )
      })
      return { geometry, material, map }
    },
    ({ geometry, material, map }) => {
      geometry.dispose()
      material.dispose()
      map.dispose()
    },
  )
}

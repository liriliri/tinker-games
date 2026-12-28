import * as T from 'three'
import { canvas2d, canvasTexture } from '../../../../../lib/textures/canvas'
import { assets } from '../assets'
import { mergeGeometries } from '../../../../../lib/models/geometry'
import { steeringGeometry, switches } from './geometry'
import {
  createCarbonTwill,
  disposeCarbonTwill,
} from '../materials/carbonTwill'
import { rubber } from '../../../../../textures/materials/rubber'
import type { DetailLevel } from '../types'

export function steeringDisplay(gear: number) {
  return assets.texture('controls/gear/' + gear, () => {
    const { c, x } = canvas2d(640, 360)
    x.fillStyle = '#040913'
    x.fillRect(0, 0, 640, 360)
    x.fillStyle = '#102334'
    x.fillRect(4, 5, 632, 47)
    x.font = 'bold 29px monospace'
    x.fillStyle = '#f3f6f8'
    x.fillText('RACE   /   GP', 18, 38)
    x.fillStyle = '#42f1d3'
    x.fillText('SYSTEM  OK', 444, 38)
    x.textAlign = 'center'
    x.font = 'bold 203px monospace'
    x.fillStyle = 'white'
    x.fillText(gear < 0 ? 'R' : gear === 0 ? 'N' : String(gear), 320, 265)
    x.font = 'bold 26px monospace'
    x.fillStyle = '#68c6eb'
    x.fillText('GEAR', 320, 97)
    for (const side of [-1, 1]) {
      const cx = 320 + side * 213
      x.fillStyle = '#a8c3ce'
      x.fillText(side < 0 ? 'DOWN' : 'UP', cx, 103)
      for (let i = 0; i < 8; i++) {
        x.fillStyle = side < 0 ? '#fd6355' : '#41eab3'
        const width = side < 0 ? 8 - i : i + 1
        x.fillRect(cx - 9 * width, 119 + 18 * i, 18 * width, 13)
      }
    }
    x.fillStyle = '#123651'
    x.fillRect(6, 289, 628, 66)
    x.font = 'bold 31px monospace'
    x.fillStyle = '#e7f3ff'
    x.fillText('DIFF   •   STRAT   •   ERS', 320, 332)
    return canvasTexture(c)
  })
}

function controlMarkings(): T.Mesh {
  const map = assets.texture('controls/markings', () => {
    const { c, x } = canvas2d(640, 320)
    x.textAlign = 'center'
    x.textBaseline = 'middle'
    x.fillStyle = '#d8dadd'
    x.font = 'bold 32px monospace'
    for (const [i, label] of ['BBAL', 'DIFF', 'ERS'].entries())
      x.fillText(label, 320 + ((i - 1) * 0.044 * 640) / 0.13, 32)
    for (const [i, [, , , left, right]] of switches.entries()) {
      for (const [row, label] of [left, right].entries()) {
        x.font = 'bold ' + (label.length === 1 ? 58 : 40) + 'px monospace'
        x.fillText(label, i * 128 + 64, 96 + row * 64)
      }
    }
    // A soft contact shadow anchors the raised controls to the laminate.
    const shadow = x.createRadialGradient(64, 256, 0, 64, 256, 63)
    shadow.addColorStop(0, 'rgba(0,0,0,0.85)')
    shadow.addColorStop(0.7, 'rgba(0,0,0,0.64)')
    shadow.addColorStop(1, 'rgba(0,0,0,0)')
    x.fillStyle = shadow
    x.fillRect(0, 192, 128, 128)
    return canvasTexture(c)
  })
  const geometry = assets.geometry('controls/markings', () => {
    const legend = new T.PlaneGeometry(0.13, 0.012)
    legend.translate(0, -0.067, 0.017)
    const parts = [legend]
    for (const [i, [x, y, z]] of switches.entries()) {
      for (const side of [-1, 1]) {
        const cap = new T.PlaneGeometry(0.012, 0.006)
        cap.translate(side * x, y, z + 0.0066)
        const uv = cap.attributes.uv
        for (let k = 0; k < uv.count; k++) {
          uv.setXY(
            k,
            (i + uv.getX(k)) / 5,
            (uv.getY(k) + (side < 0 ? 3 : 2)) / 5,
          )
        }
        parts.push(cap)
      }
    }
    const uv = legend.attributes.uv
    for (let k = 0; k < uv.count; k++) uv.setY(k, (4 + uv.getY(k)) / 5)
    function contact(x: number, y: number, size: number) {
      const patch = new T.PlaneGeometry(size, size).translate(
        x,
        y - 0.001,
        0.0152,
      )
      const uv = patch.attributes.uv
      for (let k = 0; k < uv.count; k++)
        uv.setXY(k, uv.getX(k) / 5, (uv.getY(k) * 2) / 5)
      parts.push(patch)
    }
    for (const x of [-0.044, 0, 0.044]) contact(x, -0.044, 0.044)
    for (const [x, y, z] of switches) {
      if (z > 0.015) continue
      contact(x, y, 0.021)
      contact(-x, y, 0.021)
    }
    return mergeGeometries(parts)
  })
  return new T.Mesh(
    geometry,
    new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
  )
}

export function createSteering(detail: DetailLevel) {
  const material =
    detail === 'high'
      ? new T.MeshPhysicalMaterial({
          vertexColors: true,
          metalness: 0.03,
          roughness: 0.52,
          specularIntensity: 0.24,
          envMapIntensity: 0.22,
        })
      : new T.MeshStandardMaterial({
          vertexColors: true,
          metalness: 0.18,
          roughness: 0.47,
        })
  const geometry = assets.get(
    'controls/body/' + detail,
    () => steeringGeometry(detail),
    ({ body, face, grips, hardware }) => {
      hardware?.dispose()
      body.dispose()
      face?.dispose()
      grips?.dispose()
    },
  )
  const root = new T.Mesh(geometry.body, material)
  root.name = 'steeringWheel'
  if (geometry.face && geometry.grips && geometry.hardware) {
    const weave = assets.get(
      'mat:carbonWeave',
      () => createCarbonTwill(),
      disposeCarbonTwill,
    )
    const grain = rubber.create({ scuff: 0.35 })
    const hardware = new T.MeshPhysicalMaterial({
      vertexColors: true,
      color: 0x727983,
      metalness: 0.46,
      specularIntensity: 0.3,
      roughness: 0.57,
      envMapIntensity: 0.13,
    })
    const face = new T.MeshPhysicalMaterial({
      map: weave.map,
      color: 0x686e76,
      vertexColors: true,
      envMapIntensity: 0.22,
      specularIntensity: 0.23,
      clearcoat: 0.06,
      clearcoatRoughness: 0.52,
      normalMap: weave.normalMap,
      normalScale: new T.Vector2(0.055, 0.055),
      anisotropyMap: weave.anisotropyMap,
      anisotropy: 0.42,
      roughness: 0.56,
      metalness: 0.08,
    })
    const grips = new T.MeshPhysicalMaterial({
      vertexColors: true,
      envMapIntensity: 0.32,
      specularIntensity: 0.38,
      roughness: 0.96,
      roughnessMap: grain.ormMap,
      normalMap: grain.normalMap,
      normalScale: new T.Vector2(0.42, 0.42),
      sheen: 0.18,
      sheenColor: 0x39383a,
      sheenRoughness: 0.9,
    })
    root.add(
      new T.Mesh(geometry.hardware, hardware),
      new T.Mesh(geometry.face, face),
      new T.Mesh(geometry.grips, grips),
      controlMarkings(),
    )
  }
  const panel =
    detail === 'high'
      ? new T.MeshPhysicalMaterial({
          color: 0x040609,
          emissive: 0xffffff,
          emissiveMap: steeringDisplay(1),
          roughness: 0.38,
          specularIntensity: 0.05,
          envMapIntensity: 0.14,
          toneMapped: false,
        })
      : new T.MeshBasicMaterial({ map: steeringDisplay(1), toneMapped: false })
  function display(texture: T.Texture) {
    if (panel instanceof T.MeshStandardMaterial) panel.emissiveMap = texture
    else panel.map = texture
  }
  const screen = new T.Mesh(
    assets.geometry('controls/lcd', () => new T.PlaneGeometry(0.116, 0.065)),
    panel,
  )
  screen.position.set(0, 0.036, 0.0235)
  root.add(screen)
  const leds = new T.MeshBasicMaterial({
    vertexColors: true,
    toneMapped: false,
  })
  const lights = new T.Mesh(
    assets.geometry('controls/lights', () => {
      const g = new T.PlaneGeometry(0.11, 0.004, 15, 1).toNonIndexed()
      const colors = new Float32Array(g.attributes.position.count * 3)
      const pos = g.attributes.position
      for (let i = 0; i < 15; i++) {
        const color = new T.Color(
          i < 5 ? 0x35ffaa : i < 10 ? 0xff4942 : 0x59bfff,
        )
        for (let j = 0; j < 6; j++) {
          const index = i * 6 + j
          pos.setX(
            index,
            T.MathUtils.lerp(pos.getX(index), ((i - 7) * 0.11) / 15, 0.22),
          )
          color.toArray(colors, index * 3)
        }
      }
      g.setAttribute('color', new T.BufferAttribute(colors, 3))
      return g
    }),
    leds,
  )
  lights.position.set(0, 0.083, 0.021)
  root.add(lights)
  let gear = 1
  let live = false
  return {
    root,
    setGear(value: number) {
      if (value === gear) return
      gear = value
      if (!live) display(steeringDisplay(value))
    },
    setDisplayTextures(screenMap?: T.Texture, ledMap?: T.Texture) {
      live = screenMap !== undefined
      display(screenMap ?? steeringDisplay(gear))
      leds.map = ledMap ?? null
      leds.vertexColors = ledMap === undefined
      leds.needsUpdate = true
    },
  }
}

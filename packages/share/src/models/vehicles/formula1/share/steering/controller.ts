import * as T from 'three'
import { canvas2d, canvasTexture } from '../../../../../textures/share/canvas'
import { assets } from '../assets'
import { steeringGeometry } from './geometry'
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

export function createSteering(detail: DetailLevel) {
  const material = new T.MeshStandardMaterial({
    vertexColors: true,
    metalness: 0.18,
    roughness: 0.47,
  })
  const root = new T.Mesh(
    assets.geometry('controls/body/' + detail, () => steeringGeometry(detail)),
    material,
  )
  root.name = 'steeringWheel'
  const panel = new T.MeshBasicMaterial({
    map: steeringDisplay(1),
    toneMapped: false,
  })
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
      const g = new T.PlaneGeometry(0.11, 0.006, 15, 1).toNonIndexed()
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
  return {
    root,
    setGear(value: number) {
      if (value === gear) return
      gear = value
      panel.map = steeringDisplay(value)
    },
  }
}

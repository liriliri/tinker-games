import type { Texture } from 'three'
import { assets } from '../assets'
import { canvas2d, canvasTexture } from '../../../../../lib/textures/canvas'
import type { Team } from '../types'
import { TITLE_SPONSORS } from './constants'

export function rearWingTexture(team: Team): Texture {
  const sponsorIndex = team.sponsorIndex ?? 0
  const basecoat = team.basecoat ?? team.primary
  const style = team.rearWingStyle ?? 'factory'
  const key = `livery/rearWing/${team.id}/${team.short}/${style}/${sponsorIndex}/${basecoat}/${team.secondary}/${team.accent}`
  return assets.texture(key, () => {
    const size = 512
    const { c, x } = canvas2d(size, size)
    const sponsor =
      TITLE_SPONSORS[(sponsorIndex * 3 + 1) % TITLE_SPONSORS.length]
    const ink = '#12161c'
    const light = '#f2f4f7'

    const shape = (colour: string, points: readonly [number, number][]) => {
      x.fillStyle = colour
      x.beginPath()
      points.forEach(([u, v], i) => (i ? x.lineTo(u, v) : x.moveTo(u, v)))
      x.closePath()
      x.fill()
    }

    x.fillStyle = basecoat
    x.fillRect(0, 0, size, size)

    // The flap occupies the upper half; the lower half maps to both outer caps.
    switch (style) {
      case 'classic':
        x.fillStyle = team.secondary
        x.fillRect(0, 88, size, 84)
        x.fillRect(0, 389, size, 66)
        x.fillStyle = team.accent
        for (const y of [76, 178, 381, 459]) x.fillRect(0, y, size, 5)
        break
      case 'special':
        for (const y of [0, 256]) {
          shape(team.secondary, [
            [0, y],
            [256, y + 82],
            [512, y],
            [512, y + 126],
            [256, y + 233],
            [0, y + 126],
          ])
          shape(team.accent, [
            [0, y + 32],
            [256, y + 125],
            [512, y + 32],
            [512, y + 54],
            [256, y + 151],
            [0, y + 54],
          ])
        }
        break
      case 'factory':
        x.fillStyle = team.accent
        x.fillRect(0, 0, size, 22)
        x.fillRect(0, 230, size, 26)
        shape(team.accent, [
          [0, 400],
          [512, 345],
          [512, 512],
          [0, 512],
        ])
        shape(team.secondary, [
          [0, 410],
          [512, 355],
          [512, 512],
          [0, 512],
        ])
        break
    }

    x.textAlign = 'center'
    x.textBaseline = 'middle'
    x.fillStyle = ink
    if (style === 'classic') {
      x.beginPath()
      x.roundRect(52, 77, 408, 106, 53)
      x.roundRect(145, 325, 222, 42, 21)
      x.fill()
    } else {
      x.fillRect(0, 65, size, 128)
      x.fillRect(103, 325, 306, 42)
    }
    x.fillStyle = light
    x.font =
      style === 'classic'
        ? 'italic 800 76px Georgia, serif'
        : '900 92px Helvetica, Arial, sans-serif'
    x.fillText(sponsor, 256, 130, style === 'classic' ? 360 : 420)
    x.font = '900 30px Helvetica, Arial, sans-serif'
    x.fillText(
      team.short.toUpperCase(),
      256,
      347,
      style === 'classic' ? 190 : 280,
    )

    return canvasTexture(c, { flipY: false })
  })
}

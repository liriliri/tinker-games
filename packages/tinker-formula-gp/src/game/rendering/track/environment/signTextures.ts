import type { Ctx2D } from 'tinker-share/textures/share/canvas'
import { signTexture } from './textures'

export const detectionSign = () =>
  signTexture('env/signDrsDetect', (ctx: Ctx2D, w: number, h: number) => {
    ctx.fillStyle = '#0b1626'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = '#5f7fb0'
    ctx.lineWidth = 8
    ctx.strokeRect(6, 6, w - 12, h - 12)
    ctx.fillStyle = '#ffffff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = '900 118px Helvetica, Arial, sans-serif'
    ctx.fillText('DRS', w / 2, h * 0.38)
    ctx.font = '700 50px Helvetica, Arial, sans-serif'
    ctx.fillStyle = '#9fc4ff'
    ctx.fillText('DETECTION', w / 2, h * 0.76)
  })
export const startSign = () =>
  signTexture('env/signDrsStart', (ctx: Ctx2D, w: number, h: number) => {
    ctx.fillStyle = '#06331c'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = '#3fd07a'
    ctx.lineWidth = 8
    ctx.strokeRect(6, 6, w - 12, h - 12)
    ctx.fillStyle = '#ffffff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = '900 128px Helvetica, Arial, sans-serif'
    ctx.fillText('DRS', w / 2, h * 0.4)
    ctx.font = '700 54px Helvetica, Arial, sans-serif'
    ctx.fillStyle = '#8dffbc'
    ctx.fillText('ZONE', w / 2, h * 0.77)
  })
export const brakingDistances = [50, 100, 150, 200]

export const distanceSign = (d: number) =>
  signTexture(`env/signD${d}`, (ctx: Ctx2D, w: number, h: number) => {
    ctx.fillStyle = '#f2f2ee'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = '#20242a'
    ctx.lineWidth = 10
    ctx.strokeRect(8, 8, w - 16, h - 16)
    ctx.fillStyle = '#15181c'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = '900 160px Helvetica, Arial, sans-serif'
    ctx.fillText(String(d), w / 2, h / 2 + 8)
  })

export type { DetailLevel } from '../../../lib/models/detail'
import type { buildTrafficCar } from './share/body'

export { stationWagon } from './stationWagon'
export { crossoverSuv } from './crossoverSuv'
export { cargoVan } from './cargoVan'
export {
  bakeTrafficTextures,
  installTrafficTextures,
  trafficTextureTransfers,
  type PackedTrafficTexture,
  type TrafficTextureBundle,
} from './share/materials/bakeTextures'
export type { TrafficCarOptions } from './share/body'

export async function createTrafficPacket(
  kind: Parameters<typeof buildTrafficCar>[0],
) {
  const packet = await import('./share/packet')
  return packet.createTrafficPacket(kind)
}

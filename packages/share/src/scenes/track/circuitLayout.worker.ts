import {
  prepareCircuitLayout,
  type PreparedCircuitLayout,
} from './circuitLayout'
import type { TrackDefinition } from './types'

export interface LayoutRequest {
  id: number
  track: TrackDefinition
}

export type LayoutReply =
  { id: number; layout: PreparedCircuitLayout } | { id: number; error: string }

self.onmessage = ({ data: { id, track } }: MessageEvent<LayoutRequest>) => {
  try {
    const layout = prepareCircuitLayout(track)
    const reply: LayoutReply = { id, layout }
    self.postMessage(reply, { transfer: [layout.brakeProfile.buffer] })
  } catch (error) {
    const reply: LayoutReply = { id, error: String(error) }
    self.postMessage(reply)
  }
}

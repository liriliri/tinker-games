/** Replay ring buffer — a rolling window of car states. */
import * as THREE from 'three'
import { clamp, lerp } from 'tinker-share/lib/math'
import type { FollowTarget, ReplayBufferOptions, ReplaySample } from './types'

const _qa = new THREE.Quaternion()

const _qb = new THREE.Quaternion()

const REPLAY_STRIDE = 13 // px py pz qx qy qz qw speed gLat gLong trackS onTrack t

// Fixed-size ring of car states. Cheap enough (13 floats/sample) to run all
// the time, so a replay is always available without the game having to arm it.
export class ReplayBuffer {
  hz: number
  capacity: number
  data: Float32Array
  count: number
  head: number
  time: number
  _acc: number
  _out: ReplaySample

  constructor({ seconds = 24, hz = 60 }: ReplayBufferOptions = {}) {
    this.hz = hz
    this.capacity = Math.max(8, Math.ceil(seconds * hz))
    this.data = new Float32Array(this.capacity * REPLAY_STRIDE)
    this.count = 0
    this.head = 0 // next write slot
    this.time = 0 // wall time of the newest sample
    this._acc = 0
    this._out = {
      position: new THREE.Vector3(),
      quaternion: new THREE.Quaternion(),
      speed: 0,
      telemetry: { gLat: 0, gLong: 0, trackS: 0, onTrack: true },
    }
  }

  clear(): void {
    this.count = 0
    this.head = 0
    this.time = 0
    this._acc = 0
  }

  get seconds(): number {
    return this.capacity / this.hz
  }
  get newest(): number {
    return this.time
  }
  get oldest(): number {
    return this.count >= this.capacity
      ? this.time - (this.count - 1) / this.hz
      : 0
  }
  get duration(): number {
    return Math.max(0, this.newest - this.oldest)
  }

  /** Feed one simulation frame. Resamples internally to the buffer rate. */
  push(dt: number, state: FollowTarget | null | undefined): void {
    if (!state || !state.position) return
    this._acc += dt
    const step = 1 / this.hz
    if (this.count > 0 && this._acc < step) return
    this._acc = this.count > 0 ? Math.min(this._acc - step, step) : 0
    this.time += this.count > 0 ? step : 0
    const d = this.data
    const o = this.head * REPLAY_STRIDE
    const p = state.position,
      q = state.quaternion,
      tm = state.telemetry
    d[o] = p.x
    d[o + 1] = p.y
    d[o + 2] = p.z
    d[o + 3] = q.x
    d[o + 4] = q.y
    d[o + 5] = q.z
    d[o + 6] = q.w
    d[o + 7] = state.speed ?? 0
    d[o + 8] = tm ? (tm.gLat ?? 0) : 0
    d[o + 9] = tm ? (tm.gLong ?? 0) : 0
    d[o + 10] = tm ? (tm.trackS ?? 0) : 0
    d[o + 11] = tm && tm.onTrack === false ? 0 : 1
    d[o + 12] = this.time
    this.head = (this.head + 1) % this.capacity
    if (this.count < this.capacity) this.count++
  }

  /** Slot index of the i-th oldest sample. */
  _slot(i: number): number {
    const start = this.count >= this.capacity ? this.head : 0
    return (start + i) % this.capacity
  }

  /** Interpolated state at wall time `t` (clamped into the buffer). */
  sample(t: number): ReplaySample {
    const out = this._out
    if (this.count === 0) return out
    const t0 = this.oldest
    const f = clamp((t - t0) * this.hz, 0, this.count - 1)
    const i0 = Math.floor(f)
    const i1 = Math.min(this.count - 1, i0 + 1)
    const u = f - i0
    const d = this.data
    const a = this._slot(i0) * REPLAY_STRIDE
    const b = this._slot(i1) * REPLAY_STRIDE
    out.position.set(
      lerp(d[a], d[b], u),
      lerp(d[a + 1], d[b + 1], u),
      lerp(d[a + 2], d[b + 2], u),
    )
    _qa.set(d[a + 3], d[a + 4], d[a + 5], d[a + 6])
    _qb.set(d[b + 3], d[b + 4], d[b + 5], d[b + 6])
    out.quaternion.copy(_qa).slerp(_qb, u)
    out.speed = lerp(d[a + 7], d[b + 7], u)
    out.telemetry.gLat = lerp(d[a + 8], d[b + 8], u)
    out.telemetry.gLong = lerp(d[a + 9], d[b + 9], u)
    out.telemetry.trackS = d[u < 0.5 ? a + 10 : b + 10]
    out.telemetry.onTrack = d[a + 11] > 0.5
    return out
  }
}

// --------------------------------------------------------------------------

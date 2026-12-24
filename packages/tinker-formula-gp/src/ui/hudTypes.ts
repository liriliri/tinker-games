/** HUD data contracts: circuit slice, telemetry, standings and panel options. */
import type { StandingSnapshot } from '../game/types'

interface Vec2XZ {
  x: number
  z: number
}

export interface CircuitSample {
  position: Vec2XZ
  right: Vec2XZ
  s: number
}

interface CircuitDrsZone {
  startS: number
  endS: number
}

export interface Circuit {
  samples: CircuitSample[]
  length?: number
  wrapS?: (s: number) => number
  drsZones?: CircuitDrsZone[]
  sectorStarts?: number[]
  sampleAt: (s: number) => CircuitSample
}

export interface Telemetry {
  rpmNorm?: number
  speedKph?: number
  throttle?: number
  brake?: number
  gear?: number
  drs?: boolean
  drsAvailable?: boolean
  ers?: number
  ersPower?: number
  ersDeployedLap?: number
  fuelKg?: number
  fuelLapsMargin?: number
}

export type RaceSnapshot = Partial<import('../game/types').RaceSnapshot>

export interface CarDot {
  position: number
  index: number
  s: number
  lateral: number
  colour: string
}

export interface HUDFrame {
  dt?: number
  telemetry?: Telemetry
  race?: RaceSnapshot
  cars?: CarDot[]
  playerIndex?: number
  banner?: string | null
  flag?: string
}

export interface HUDAttach {
  circuit?: Circuit
}

export interface Cut {
  tl?: number
  tr?: number
  br?: number
  bl?: number
}

export interface PanelOptions {
  cut?: Cut
  radius?: number
  flat?: boolean
  fill?: string
  top?: string
  bottom?: string
  accent?: string
  accentSide?: string
  accentH?: number
  edge?: string
}

export interface TextOptions {
  size?: number
  weight?: number
  font?: string
  align?: CanvasTextAlign
  baseline?: CanvasTextBaseline
  spacing?: number
  slant?: number
  shadow?: string
  shadowBlur?: number
  shadowY?: number
  glow?: string
  glowBlur?: number
  colour?: string
}

export interface LabelOptions {
  size?: number
  colour?: string
  align?: CanvasTextAlign
}

export interface BarOptions {
  track?: string
  glow?: boolean
  glowBlur?: number
}

export interface TraceSink {
  moveTo(x: number, y: number): void
  lineTo(x: number, y: number): void
  arcTo(x1: number, y1: number, x2: number, y2: number, radius: number): void
  closePath(): void
}

export interface RowAnim {
  y: number
  pos: number
  flash: number
  dir: number
  seen: number
}

export interface Toast {
  key: string
  title: string
  value: string
  sub: string
  colour: string
  life: number
  age: number
}

export interface ToastInput {
  key: string
  title: string
  value: string
  sub: string
  colour: string
  life: number
}

export interface SlotItem {
  title: string
  value: string
  sub: string
  colour: string
}

export interface TowerRowItem {
  e: StandingSnapshot
  r: RowAnim
  i: number
  gap: number
  prev: number
}

export interface MiniTransform {
  scale: number
  ox: number
  oy: number
}

export interface MiniSectorMark {
  x: number
  y: number
  nx: number
  ny: number
  out: number
}

export interface MiniDot {
  s: number
  bx: number
  by: number
  nx: number
  ny: number
  me: boolean
  colour: string
  pos: number
  x: number
  y: number
}

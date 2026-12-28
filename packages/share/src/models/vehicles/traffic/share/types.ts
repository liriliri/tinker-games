import type { DetailLevel } from '../../../../lib/models/detail'
import type {
  ColorRepresentation,
  Group,
  Mesh,
  MeshStandardMaterial,
} from 'three'

export interface TrafficCarOptions {
  detail?: DetailLevel
  color?: ColorRepresentation
}

export interface Dimensions {
  length: number
  width: number
  belt: number
  roof: number
  radius: number
  wheelbase: number
  clearance: number
  windshield: number
  color: number
}

export const dimensions = {
  wagon: {
    length: 4.65,
    width: 1.82,
    belt: 0.88,
    roof: 1.47,
    radius: 0.32,
    wheelbase: 2.78,
    clearance: 0.17,
    windshield: -0.93,
    color: 0x306881,
  },
  suv: {
    length: 4.45,
    width: 1.89,
    belt: 1.04,
    roof: 1.71,
    radius: 0.37,
    wheelbase: 2.69,
    clearance: 0.24,
    windshield: -0.85,
    color: 0x9a573d,
  },
  van: {
    length: 4.97,
    width: 1.96,
    belt: 1.14,
    roof: 1.98,
    radius: 0.35,
    wheelbase: 3.1,
    clearance: 0.22,
    windshield: -1.37,
    color: 0xd4dbd7,
  },
} satisfies Record<string, Dimensions>

export type CarKind = keyof typeof dimensions
export type Point = [number, number, number]

export type BoxFn = (
  parent: Group,
  material: MeshStandardMaterial,
  w: number,
  h: number,
  l: number,
  x: number,
  y: number,
  z: number,
  radius?: number,
) => Mesh

export type LineFn = (
  material: MeshStandardMaterial,
  radius: number,
  points: Point[],
) => void

export type SampleFn = <T>(count: number, fn: (t: number) => T) => T[]

export type EndCapFn = (
  points: Point[],
  indices: number[][],
  start: number,
) => void

export type PanelFn = (
  material: MeshStandardMaterial,
  z: number,
  base: number,
  outline: [number, number][],
  depth: number,
  bevel: number,
  side?: number,
) => void

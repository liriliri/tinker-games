import * as THREE from 'three'

/**
 * The geometry kit: a small box-and-cylinder builder that assembles props from
 * primitives. Every part is appended to flat buffers, so a whole prop ends up
 * as ONE geometry with vertex colours — which is what lets a hundred fence
 * posts share a single draw call.
 *
 * Each vertex carries a `mask` value alongside its colour: 0 means "painted
 * as authored", 1 means "tint this with a per-instance colour". Materials read
 * the mask to know which parts take the instance colour.
 */

export interface KitAddOptions {
  x?: number
  y?: number
  z?: number
  rx?: number
  ry?: number
  rz?: number
  colour?: THREE.ColorRepresentation
  uv?: [number, number] | null
  uvo?: [number, number] | null
  dispose?: boolean
  mask?: number
  scale?: [number, number, number] | null
}

export interface KitCylOptions extends KitAddOptions {
  r2?: number
}

const _col = new THREE.Color()
const _m2 = new THREE.Matrix4()
const _v = new THREE.Vector3()

export class Kit {
  pos: number[]
  nrm: number[]
  uv: number[]
  col: number[]
  idx: number[]
  msk: number[]
  uvScale: number
  masked: boolean

  constructor(uvScale = 0.5) {
    this.pos = []
    this.nrm = []
    this.uv = []
    this.col = []
    this.idx = []
    this.msk = []
    this.uvScale = uvScale
    this.masked = false
  }

  add(
    geo: THREE.BufferGeometry,
    {
      x = 0,
      y = 0,
      z = 0,
      rx = 0,
      ry = 0,
      rz = 0,
      colour = 0xffffff,
      uv = null,
      uvo = null,
      dispose = false,
      mask = 0,
      scale = null,
    }: KitAddOptions = {},
  ): this {
    const g = geo.index ? geo.toNonIndexed() : geo
    const m = new THREE.Matrix4()
      .makeRotationFromEuler(new THREE.Euler(rx, ry, rz))
      .setPosition(x, y, z)
    if (scale) m.multiply(_m2.makeScale(scale[0], scale[1], scale[2]))
    if (mask) this.masked = true
    const p = (g.attributes.position as THREE.BufferAttribute).array
    const na = (g.attributes.normal as THREE.BufferAttribute).array
    const ua = g.attributes.uv
      ? (g.attributes.uv as THREE.BufferAttribute).array
      : null
    const base = this.pos.length / 3
    const nrmM = new THREE.Matrix3().getNormalMatrix(m)
    const c = _col.set(colour)
    const su = uv ? uv[0] : this.uvScale
    const sv = uv ? uv[1] : this.uvScale
    const ou = uvo ? uvo[0] : 0
    const ov = uvo ? uvo[1] : 0
    for (let i = 0; i < p.length; i += 3) {
      _v.set(p[i], p[i + 1], p[i + 2]).applyMatrix4(m)
      this.pos.push(_v.x, _v.y, _v.z)
      _v.set(na[i], na[i + 1], na[i + 2])
        .applyMatrix3(nrmM)
        .normalize()
      this.nrm.push(_v.x, _v.y, _v.z)
      const j = (i / 3) * 2
      this.uv.push((ua ? ua[j] : 0) * su + ou, (ua ? ua[j + 1] : 0) * sv + ov)
      this.col.push(c.r, c.g, c.b)
      this.msk.push(mask)
    }
    for (let i = 0; i < p.length / 3; i++) this.idx.push(base + i)
    if (g !== geo) g.dispose()
    if (dispose) geo.dispose()
    return this
  }

  box(w: number, h: number, d: number, o: KitAddOptions = {}): this {
    const g = new THREE.BoxGeometry(w, h, d)
    this.add(g, {
      ...o,
      uv: o.uv ?? [Math.max(w, d) * this.uvScale, h * this.uvScale],
      dispose: true,
    })
    return this
  }

  cyl(r: number, h: number, seg: number, o: KitCylOptions = {}): this {
    const g = new THREE.CylinderGeometry(r, o.r2 ?? r, h, seg, 1)
    this.add(g, {
      ...o,
      uv: o.uv ?? [r * 6 * this.uvScale, h * this.uvScale],
      dispose: true,
    })
    return this
  }

  sph(r: number, seg: number, o: KitAddOptions = {}): this {
    const g = new THREE.SphereGeometry(
      r,
      seg,
      Math.max(3, Math.round(seg * 0.7)),
    )
    this.add(g, {
      ...o,
      uv: o.uv ?? [r * 6 * this.uvScale, r * 4 * this.uvScale],
      dispose: true,
    })
    return this
  }

  /** Project the axis-aligned boxes added so far at a uniform scale on all faces. */
  projectBoxUVs(tileSize: number): this {
    for (let i = 0, j = 0; i < this.pos.length; i += 3, j += 2) {
      const x = this.pos[i]
      const y = this.pos[i + 1]
      const z = this.pos[i + 2]
      const nx = this.nrm[i]
      const ny = this.nrm[i + 1]
      const nz = this.nrm[i + 2]
      this.uv[j] = (nx ? -nx * z : nz ? nz * x : x) / tileSize
      this.uv[j + 1] = (ny ? -ny * z : y) / tileSize
    }
    return this
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    if (this.masked)
      g.setAttribute('aMask', new THREE.Float32BufferAttribute(this.msk, 1))
    g.setIndex(this.idx)
    g.computeBoundingSphere()
    return g
  }
}

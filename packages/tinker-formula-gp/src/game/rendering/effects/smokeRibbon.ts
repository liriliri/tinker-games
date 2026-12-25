import * as THREE from 'three'

const MAX_TRAILS = 16
const MAX_NODES = 24
const VERTS_PER_TRAIL = MAX_NODES * 2
const INDS_PER_TRAIL = (MAX_NODES - 1) * 6

const RIBBON_VERT = /* glsl */ `
attribute vec2 aInfo; // x = normalised age (0..1), y = intensity (0..1)
varying vec2 vUv;
varying float vAge;
varying float vIntensity;
varying float vViewZ;

void main() {
  vUv = uv;
  vAge = aInfo.x;
  vIntensity = aInfo.y;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewZ = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`

const RIBBON_FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform float uTime;
uniform vec3 uColour;
uniform vec3 uFogColour;
uniform float uFogDensity;

varying vec2 vUv;
varying float vAge;
varying float vIntensity;
varying float vViewZ;

void main() {
  if (vIntensity <= 0.004 || vAge >= 1.0) discard;

  // Soft ribbon edge across width (0..1) and tapered birth/tail along length.
  float edge = sin(clamp(vUv.y, 0.0, 1.0) * 3.14159265);
  edge = edge * edge;

  // Sample FBM noise from the smoke atlas (G/B channels) scrolling slightly along the trail.
  vec2 nUv = vec2(vUv.x * 0.5 + uTime * 0.08, vUv.y * 0.5);
  vec2 nUv2 = vec2(vUv.x * 0.27 - uTime * 0.04 + 0.5, vUv.y * 0.5 + 0.5);
  float n1 = texture2D(uMap, fract(nUv)).g;
  float n2 = texture2D(uMap, fract(nUv2)).b;
  float noise = mix(n1, n2, 0.45);

  // Noise erosion dissolves the tail organically while keeping the wheel wake solid.
  float late = smoothstep(0.2, 1.0, vAge);
  float erode = mix(1.0, smoothstep(late * 0.62, late * 0.62 + 0.36, noise + edge * 0.38), late);
  float lifeFade = (1.0 - smoothstep(0.25, 1.0, vAge)) * smoothstep(0.0, 0.06, vAge + 0.03);
  float alpha = edge * erode * lifeFade * vIntensity * 0.72;
  if (alpha < 0.004) discard;

  float fogF = 1.0 - exp(-vViewZ * vViewZ * uFogDensity * uFogDensity);
  vec3 col = mix(uColour, uFogColour, fogF * 0.88);
  gl_FragColor = vec4(col, alpha);
}
`

interface TrailNode {
  x: number
  y: number
  z: number
  age: number
  maxAge: number
  width: number
  intensity: number
}

interface Trail {
  key: string
  nodes: TrailNode[]
  lastSeen: number
}

const _seg = new THREE.Vector3()
const _toCam = new THREE.Vector3()
const _side = new THREE.Vector3()

/**
 * Single batched dynamic ribbon mesh for continuous high-speed tyre smoke
 * trails. Draws up to 16 wheel ribbons in one draw call with scrolling noise
 * erosion and zero CPU particle sorting.
 */
export class SmokeRibbon {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  private readonly trails: Trail[] = []
  private readonly trailByKey = new Map<string, Trail>()
  private readonly positions: Float32Array
  private readonly uvs: Float32Array
  private readonly info: Float32Array
  private readonly indices: Uint16Array
  private activeTime = 0

  constructor(scene: THREE.Scene, smokeMap: THREE.Texture) {
    const totalVerts = MAX_TRAILS * VERTS_PER_TRAIL
    const totalInds = MAX_TRAILS * INDS_PER_TRAIL
    this.positions = new Float32Array(totalVerts * 3)
    this.uvs = new Float32Array(totalVerts * 2)
    this.info = new Float32Array(totalVerts * 2)
    this.indices = new Uint16Array(totalInds)

    let p = 0
    for (let t = 0; t < MAX_TRAILS; t++) {
      const base = t * VERTS_PER_TRAIL
      for (let i = 0; i < MAX_NODES - 1; i++) {
        const a = base + i * 2
        const b = a + 1
        const c = a + 2
        const d = a + 3
        this.indices[p++] = a
        this.indices[p++] = b
        this.indices[p++] = c
        this.indices[p++] = b
        this.indices[p++] = d
        this.indices[p++] = c
      }
    }

    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3))
    geo.setAttribute('uv', new THREE.BufferAttribute(this.uvs, 2))
    geo.setAttribute('aInfo', new THREE.BufferAttribute(this.info, 2))
    geo.setIndex(new THREE.BufferAttribute(this.indices, 1))
    geo.setDrawRange(0, 0)

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: smokeMap },
        uTime: { value: 0 },
        uColour: { value: new THREE.Color(0xd2d6dc) },
        uFogColour: { value: new THREE.Color(0x9fb6cf) },
        uFogDensity: { value: 0 },
      },
      vertexShader: RIBBON_VERT,
      fragmentShader: RIBBON_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    })

    this.mesh = new THREE.Mesh(geo, mat)
    this.mesh.name = 'TyreSmokeRibbons'
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 19
    scene.add(this.mesh)
  }

  /** Append a sample for a sliding/locking wheel trail. */
  emit(
    key: string,
    x: number,
    y: number,
    z: number,
    width: number,
    intensity: number,
    maxAge = 1.25,
  ): void {
    let trail = this.trailByKey.get(key)
    if (!trail) {
      if (this.trails.length >= MAX_TRAILS) {
        // Reuse the oldest stale trail slot.
        let oldest = this.trails[0]
        for (const t of this.trails) {
          if (t.lastSeen < oldest.lastSeen) oldest = t
        }
        this.trailByKey.delete(oldest.key)
        oldest.key = key
        oldest.nodes.length = 0
        trail = oldest
      } else {
        trail = { key, nodes: [], lastSeen: this.activeTime }
        this.trails.push(trail)
      }
      this.trailByKey.set(key, trail)
    }

    trail.lastSeen = this.activeTime
    const nodes = trail.nodes
    if (nodes.length > 0) {
      const head = nodes[0]
      const dx = x - head.x
      const dy = y - head.y
      const dz = z - head.z
      const d2 = dx * dx + dy * dy + dz * dz
      // Break if teleported or re-started after a gap.
      if (d2 > 64) {
        nodes.length = 0
      } else if (d2 < 0.28) {
        head.x = x
        head.y = y
        head.z = z
        head.age = 0
        head.intensity = Math.max(head.intensity, intensity)
        head.width = width
        return
      }
    }

    nodes.unshift({ x, y, z, age: 0, maxAge, width, intensity })
    if (nodes.length > MAX_NODES) nodes.pop()
  }

  update(
    dt: number,
    camPos: THREE.Vector3,
    fogColour: THREE.Color | null,
    fogDensity: number,
    windX: number,
    windZ: number,
  ): void {
    this.activeTime += dt
    const u = this.mesh.material.uniforms
    u.uTime.value = this.activeTime
    if (fogColour) u.uFogColour.value.copy(fogColour)
    u.uFogDensity.value = fogDensity

    let usedTrails = 0
    for (let t = 0; t < this.trails.length; t++) {
      const trail = this.trails[t]
      const nodes = trail.nodes
      for (let i = nodes.length - 1; i >= 0; i--) {
        const n = nodes[i]
        n.age += dt
        n.y += dt * (0.28 + n.age * 0.22)
        n.x += windX * dt * 0.25
        n.z += windZ * dt * 0.25
        if (n.age >= n.maxAge) nodes.splice(i, 1)
      }
      if (nodes.length < 2) continue

      const base = usedTrails * VERTS_PER_TRAIL
      for (let i = 0; i < MAX_NODES; i++) {
        const vIdx = base + i * 2
        if (i >= nodes.length) {
          // Collapse unused tail vertices cleanly.
          const last = nodes[nodes.length - 1]
          this.positions[vIdx * 3] = last.x
          this.positions[vIdx * 3 + 1] = last.y
          this.positions[vIdx * 3 + 2] = last.z
          this.positions[(vIdx + 1) * 3] = last.x
          this.positions[(vIdx + 1) * 3 + 1] = last.y
          this.positions[(vIdx + 1) * 3 + 2] = last.z
          this.info[vIdx * 2] = 1
          this.info[vIdx * 2 + 1] = 0
          this.info[(vIdx + 1) * 2] = 1
          this.info[(vIdx + 1) * 2 + 1] = 0
          continue
        }

        const n = nodes[i]
        const prev = nodes[Math.max(0, i - 1)]
        const next = nodes[Math.min(nodes.length - 1, i + 1)]
        _seg.set(next.x - prev.x, next.y - prev.y, next.z - prev.z)
        if (_seg.lengthSq() < 1e-6) _seg.set(0, 0, 1)
        _seg.normalize()
        _toCam.set(camPos.x - n.x, camPos.y - n.y, camPos.z - n.z).normalize()
        _side.crossVectors(_seg, _toCam)
        if (_side.lengthSq() < 1e-5) _side.set(1, 0, 0)
        _side.normalize()

        const ageN = Math.min(1, n.age / n.maxAge)
        const halfW = n.width * (0.62 + ageN * 1.65)
        const sx = _side.x * halfW
        const sy = _side.y * halfW
        const sz = _side.z * halfW

        this.positions[vIdx * 3] = n.x - sx
        this.positions[vIdx * 3 + 1] = n.y - sy
        this.positions[vIdx * 3 + 2] = n.z - sz
        this.positions[(vIdx + 1) * 3] = n.x + sx
        this.positions[(vIdx + 1) * 3 + 1] = n.y + sy
        this.positions[(vIdx + 1) * 3 + 2] = n.z + sz

        const uCoord = i / (MAX_NODES - 1)
        this.uvs[vIdx * 2] = uCoord
        this.uvs[vIdx * 2 + 1] = 0
        this.uvs[(vIdx + 1) * 2] = uCoord
        this.uvs[(vIdx + 1) * 2 + 1] = 1

        this.info[vIdx * 2] = ageN
        this.info[vIdx * 2 + 1] = n.intensity
        this.info[(vIdx + 1) * 2] = ageN
        this.info[(vIdx + 1) * 2 + 1] = n.intensity
      }
      usedTrails++
    }

    const geo = this.mesh.geometry
    geo.setDrawRange(0, usedTrails * INDS_PER_TRAIL)
    if (usedTrails > 0) {
      ;(geo.attributes.position as THREE.BufferAttribute).needsUpdate = true
      ;(geo.attributes.uv as THREE.BufferAttribute).needsUpdate = true
      ;(geo.attributes.aInfo as THREE.BufferAttribute).needsUpdate = true
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
    this.mesh.removeFromParent()
  }
}

import * as THREE from 'three'

/**
 * Procedural texture primitives.
 *
 * Everything is generated in code — there are no image files to load — so the
 * helpers here write straight into byte buffers and hand them to the GPU.
 */

/** Albedo / roughness / normal set shared by the procedural surface maps. */
export interface SurfaceMaps {
  map: THREE.DataTexture
  roughnessMap: THREE.DataTexture
  normalMap: THREE.DataTexture
}

/** Writes one RGBA pixel into a byte buffer. */
export function writeRgba(
  data: Uint8Array,
  pixel: number,
  r: number,
  g: number,
  b: number,
  a = 255,
) {
  data[pixel] = r
  data[pixel + 1] = g
  data[pixel + 2] = b
  data[pixel + 3] = a
}

/** Writes one opaque grey pixel into an RGBA byte buffer. */
export function writeGray(data: Uint8Array, pixel: number, value: number) {
  writeRgba(data, pixel, value, value, value)
}

export function toByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value * 255)))
}

/**
 * RGBA DataTexture with repeat + mipmaps for procedural albedo / maps.
 *
 * `colorSpace` decides how the bytes are read: SRGBColorSpace for albedo,
 * NoColorSpace for data maps (roughness, normal, ORM). `aniso` is the
 * anisotropy to request; the driver clamps it to what the GPU supports.
 */
export function dataToTexture(
  data: Uint8Array,
  size: number,
  colorSpace: THREE.ColorSpace,
  aniso = 4,
): THREE.DataTexture {
  const texture = new THREE.DataTexture(
    data,
    size,
    size,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  )
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = aniso
  texture.colorSpace = colorSpace
  texture.needsUpdate = true
  texture.flipY = false
  return texture
}

/**
 * Tangent-space normals from a height field, by central difference.
 * `wrap` for seamless tiles; otherwise edges clamp.
 */
export function heightToNormalData(
  height: Float32Array,
  size: number,
  strength: number,
  wrap = false,
) {
  const normals = new Uint8Array(size * size * 4)
  writeHeightNormals(
    normals,
    size,
    size,
    (x, y) => height[y * size + x],
    strength,
    wrap,
  )
  return normals
}

export function writeHeightNormals(
  normals: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  sample: (x: number, y: number) => number,
  strength: number,
  wrap: boolean,
) {
  for (let y = 0; y < height; y++) {
    const up = y === 0 ? (wrap ? height - 1 : 0) : y - 1
    const down = y === height - 1 ? (wrap ? 0 : y) : y + 1
    for (let x = 0; x < width; x++) {
      const left = x === 0 ? (wrap ? width - 1 : 0) : x - 1
      const right = x === width - 1 ? (wrap ? 0 : x) : x + 1
      const dx = (sample(right, y) - sample(left, y)) * strength
      const dy = (sample(x, down) - sample(x, up)) * strength
      const invLen = 1 / Math.hypot(dx, dy, 1)
      const pixel = (y * width + x) * 4
      normals[pixel] = toByte(0.5 - dx * invLen * 0.5)
      normals[pixel + 1] = toByte(0.5 - dy * invLen * 0.5)
      normals[pixel + 2] = toByte(0.5 + 0.5 * invLen)
      normals[pixel + 3] = 255
    }
  }
}

/**
 * Tangent-space normals from a height field, by the Sobel operator.
 *
 * The Sobel kernel weights the diagonal neighbours, so it keeps the creases
 * of a height field sharper than the central difference above. The field
 * always wraps.
 */
export function sobelNormalBytes(
  h: Float32Array,
  width: number,
  height: number,
  strength: number,
): Uint8Array {
  const px = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    const row = y * width
    const rowM = (y === 0 ? height - 1 : y - 1) * width
    const rowP = (y === height - 1 ? 0 : y + 1) * width
    for (let x = 0; x < width; x++) {
      const xm = x === 0 ? width - 1 : x - 1
      const xp = x === width - 1 ? 0 : x + 1
      const dx =
        h[rowM + xp] +
        2 * h[row + xp] +
        h[rowP + xp] -
        (h[rowM + xm] + 2 * h[row + xm] + h[rowP + xm])
      const dy =
        h[rowP + xm] +
        2 * h[rowP + x] +
        h[rowP + xp] -
        (h[rowM + xm] + 2 * h[rowM + x] + h[rowM + xp])
      const nx = -dx * strength
      const ny = -dy * strength
      const nz = 1
      const inv = 1 / Math.hypot(nx, ny, nz)
      const i = (row + x) * 4
      px[i] = toByte(nx * inv * 0.5 + 0.5)
      px[i + 1] = toByte(ny * inv * 0.5 + 0.5)
      px[i + 2] = toByte(nz * inv * 0.5 + 0.5)
      px[i + 3] = 255
    }
  }
  return px
}

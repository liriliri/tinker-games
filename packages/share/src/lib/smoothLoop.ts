/** Circular 1-D box blur; Float32 stays single precision, Float64 stays double precision. */
export function smoothLoop(
  arr: Float32Array,
  radius: number,
  passes?: number,
): Float32Array
export function smoothLoop(
  arr: Float64Array,
  radius: number,
  passes?: number,
): Float64Array
export function smoothLoop(
  arr: Float32Array | Float64Array,
  radius: number,
  passes = 1,
): Float32Array | Float64Array {
  const n = arr.length
  const wide = arr instanceof Float64Array
  const width = radius * 2 + 1
  const inv = 1 / width
  let src = arr
  for (let p = 0; p < passes; p++) {
    const out = wide ? new Float64Array(n) : new Float32Array(n)
    let acc = 0
    for (let k = -radius; k <= radius; k++) acc += src[((k % n) + n) % n]
    for (let i = 0; i < n; i++) {
      out[i] = wide ? acc / width : acc * inv
      acc += src[(i + radius + 1) % n] - src[(((i - radius) % n) + n) % n]
    }
    src = out
  }
  return src
}

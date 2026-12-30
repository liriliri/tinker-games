import type * as THREE from 'three'

// Three flattens and uploads matrix arrays even when the previous material
// used the same cascades. Only install this on our static-shadow program keys.
const snapshots = new WeakMap<object, THREE.Matrix4[]>()

export function cacheShadowMatrices(
  renderer: THREE.WebGLRenderer,
  material: THREE.Material,
  uniforms: Record<string, THREE.IUniform & { needsUpdate?: boolean }>,
) {
  const original = uniforms.directionalShadowMatrix
  if (!original || original.needsUpdate !== undefined) return
  const properties = renderer.properties.get(material) as {
    currentProgram?: object
  }
  uniforms.directionalShadowMatrix = {
    value: original.value,
    get needsUpdate() {
      const program = properties.currentProgram
      const matrices: THREE.Matrix4[] = this.value
      if (!program || !matrices?.length) return true
      const previous = snapshots.get(program)
      if (!previous || previous.length !== matrices.length) {
        snapshots.set(
          program,
          matrices.map((matrix) => matrix.clone()),
        )
        return true
      }
      let changed = false
      for (let i = 0; i < matrices.length; i++) {
        if (!previous[i].equals(matrices[i])) {
          previous[i].copy(matrices[i])
          changed = true
        }
      }
      return changed
    },
  }
}

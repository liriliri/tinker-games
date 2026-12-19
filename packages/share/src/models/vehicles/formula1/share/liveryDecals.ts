/**
 * The team decals that sit on top of the paint.
 */

import { assets } from './assets'
import { loft } from '../../../../lib/three/geometry'
import { haloCurve, haloProfile, numberPanelTexture } from './liveryHelmet'
import type { CarEntry } from './types'
import * as THREE from 'three'

/** The parts of the per-car material bundle that `buildTeamDecals` touches. */
export interface TeamDecalMaterials {
  /** Owned extras; the number-panel material is appended so dispose() frees it. */
  extra: THREE.Material[]
  haloTip: THREE.Material
}

/**
 * Per-car decoration that cannot live in the merged, shared chassis buckets:
 * the rear-wing number panels and the coloured halo tip.
 *
 * @param {{team:object, driver:object, seat:number}} entry
 * @param {object} materials  the bundle from createCarMaterials
 * @returns {THREE.Group} in car-local space
 */
export function buildTeamDecals(
  entry: CarEntry,
  materials: TeamDecalMaterials,
): THREE.Group {
  const group = new THREE.Group()
  group.name = 'teamDecals'

  // Rear-wing endplate number panels (one per side, facing outboard).
  const panelGeo = assets.geometry(
    'livery/panelGeo',
    () => new THREE.PlaneGeometry(0.2, 0.17),
  )
  const panelMat = new THREE.MeshPhysicalMaterial({
    map: numberPanelTexture(entry.team, entry.driver),
    roughness: 0.34,
    metalness: 0.0,
    clearcoat: 0.8,
    clearcoatRoughness: 0.1,
    envMapIntensity: 1.0,
  })
  materials.extra.push(panelMat)
  for (const side of [-1, 1]) {
    const m = new THREE.Mesh(panelGeo, panelMat)
    m.position.set(side * 0.5335, 0.655, 2.275)
    m.rotation.y = (side * Math.PI) / 2
    m.castShadow = false
    m.receiveShadow = true
    group.add(m)
  }

  // HALO TIP SLEEVE — the quickest way to tell cars apart on TV, and the fastest
  // way to ruin the cockpit frame if it is too big.
  //
  // Two things were wrong. (1) It spanned the middle 28% of the spline — the
  // ENTIRE hoop a head-on or onboard camera sees. 16% still gives the car a
  // clear team flash at the nose while leaving the shoulders as bare carbon.
  // (2) It was a constant-section banana ending in two hard butt ends. `grow`
  // now ramps from 0.6 mm at each end to 3 mm in the middle, so the sleeve
  // fairs into the black section the way a masked-off paint edge does.
  const haloGeo = assets.geometry('livery/haloTip', () => {
    const full = haloCurve()
    const T0 = 0.42,
      T1 = 0.58
    const N = 44
    const up = new THREE.Vector3(0, 1, 0)
    const T = new THREE.Vector3(),
      Nv = new THREE.Vector3(),
      B = new THREE.Vector3()
    const sections: THREE.Vector3[][] = []
    for (let i = 0; i <= N; i++) {
      const f = i / N
      const t = T0 + f * (T1 - T0)
      // sin^0.4 rises fast then plateaus: full thickness over the middle 70% of
      // the sleeve, a short fair-in at each end rather than a lens shape.
      const grow = 0.0006 + 0.0024 * Math.pow(Math.sin(Math.PI * f), 0.4)
      const p = full.getPointAt(t)
      full.getTangentAt(t, T)
      Nv.crossVectors(up, T).normalize()
      B.crossVectors(T, Nv).normalize()
      sections.push(
        haloProfile(16, grow).map(
          (q) =>
            new THREE.Vector3(
              p.x + Nv.x * q.x + B.x * q.y,
              p.y + Nv.y * q.x + B.y * q.y,
              p.z + Nv.z * q.x + B.z * q.y,
            ),
        ),
      )
    }
    const g = loft(sections, { closed: true, caps: true })
    g.computeVertexNormals()
    return g
  })
  const halo = new THREE.Mesh(haloGeo, materials.haloTip)
  halo.castShadow = true
  group.add(halo)

  return group
}

// ---------------------------------------------------------------------------

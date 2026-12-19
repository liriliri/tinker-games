/**
 * Tyre, rim, wheel cover, nut, brake and linkage geometry.
 *
 * Each corner is a small kinematic chain, all expressed in CAR-LOCAL space: travelPivot (vertical travel), steerPivot (rotation.y), spinGroup (rotation.x). The upright, caliper and brake sit on the steer pivot and do not spin.
 */

import { assets } from './assets'
import { loft, mergeGeometries } from '../../../../lib/three/geometry'
import { clamp, lerp, smoothstep } from '../../../../lib/math'
import { hashSeed, makeRng } from '../../../../textures/share/noise'
import {
  HALF_PROFILE,
  PROFILE,
  RIM_RADIUS,
  V_BAND_A,
  V_BAND_B,
  V_TREAD_IN,
  V_TREAD_OUT,
  canvas2d,
  profileAtV,
} from './wheelTyre'
import * as THREE from 'three'

/**
 * Lathed tyre carcass. Axis is +X after the rotation.
 * `grooved` cuts real tread blocks into the crown for the wet compounds.
 */
export function buildTyreGeometry(
  halfWidth: number,
  grooved: boolean,
): THREE.BufferGeometry {
  const segs = grooved ? 176 : 96
  const pts = PROFILE.map(([r, a]) => new THREE.Vector2(r, a * halfWidth))
  const g = new THREE.LatheGeometry(pts, segs)

  if (grooved) {
    // Radial grooves + circumferential lanes, displaced into the crown only.
    const pos = g.attributes.position
    const uv = g.attributes.uv
    for (let i = 0; i < pos.count; i++) {
      const v = uv.getY(i)
      if (v < V_TREAD_IN - 0.02 || v > V_TREAD_OUT + 0.02) continue
      const u = uv.getX(i)
      const t = (v - V_TREAD_IN) / (V_TREAD_OUT - V_TREAD_IN)
      const lane = Math.abs(Math.sin((t * 3.5 + 0.25) * Math.PI))
      const block = Math.abs(Math.sin((u * 13 + t * 1.8) * Math.PI))
      const cut = Math.min(lane, block)
      if (cut > 0.32) continue
      const depth = 0.0085 * (1 - cut / 0.32)
      const y = pos.getY(i),
        z = pos.getZ(i)
      const r = Math.hypot(y, z) || 1
      pos.setY(i, y * (1 - depth / r))
      pos.setZ(i, z * (1 - depth / r))
    }
    pos.needsUpdate = true
  }

  g.rotateZ(-Math.PI / 2) // lathe axis Y -> car-local X
  g.computeVertexNormals()
  return g
}

/** Mirror a tyre geometry's u so the moulded lettering reads on the far side. */
export function mirrorU(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.clone()
  const uv = g.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i))
  uv.needsUpdate = true
  return g
}

/** Thin proud ring following the sidewall, carrying the compound colour. */
export function buildBandGeometry(halfWidth: number): THREE.BufferGeometry {
  const pts = []
  const N = 7
  for (let i = 0; i < N; i++) {
    const v = lerp(V_BAND_A - 0.004, V_BAND_B + 0.004, i / (N - 1))
    const [r, aF] = profileAtV(v)
    const [r1, aF1] = profileAtV(Math.min(1, v + 0.01))
    const [r0, aF0] = profileAtV(Math.max(0, v - 0.01))
    const dr = r1 - r0,
      da = (aF1 - aF0) * halfWidth
    const len = Math.hypot(dr, da) || 1
    // outward surface normal of the profile curve
    const nr = da / len,
      na = -dr / len
    pts.push(new THREE.Vector2(r + nr * 0.0018, aF * halfWidth + na * 0.0018))
  }
  const g = new THREE.LatheGeometry(pts, 96)
  g.rotateZ(-Math.PI / 2)
  g.computeVertexNormals()
  return g
}

/** Turn a surface inside out, in place: reversed winding AND flipped normals. */
function flipFaces(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const idx = g.index as THREE.BufferAttribute
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i)
    idx.setX(i, idx.getX(i + 2))
    idx.setX(i + 2, a)
  }
  idx.needsUpdate = true
  const n = g.attributes.normal
  for (let i = 0; i < n.count; i++)
    n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i))
  n.needsUpdate = true
  return g
}

/** Explicit polygon ring — avoids Path.absarc's shared `curveSegments`. */
function circlePoly(
  r: number,
  n: number,
  cx = 0,
  cy = 0,
  cw = false,
): THREE.Vector2[] {
  const pts = []
  for (let i = 0; i < n; i++) {
    const a = (cw ? -1 : 1) * (i / n) * Math.PI * 2
    pts.push(new THREE.Vector2(cx + Math.cos(a) * r, cy + Math.sin(a) * r))
  }
  return pts
}

/** Swept turbine-blade slot: the angle marches with radius so it reads as a fan. */
function bladeSlot(
  r0: number,
  r1: number,
  aMid: number,
  halfW: number,
  twist: number,
  seg = 8,
): THREE.Vector2[] {
  const pts = []
  for (let i = 0; i <= seg; i++) {
    const t = i / seg,
      r = lerp(r0, r1, t),
      a = aMid + twist * t + halfW
    pts.push(new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r))
  }
  for (let i = seg; i >= 0; i--) {
    const t = i / seg,
      r = lerp(r0, r1, t),
      a = aMid + twist * t - halfW
    pts.push(new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r))
  }
  return pts
}

/** Outboard face of the rim barrel: where the aero cover sits. */
export const coverPlaneX = (halfWidth: number): number => halfWidth * 0.8

// ---------------------------------------------------------------------------
// The 2022+ aero wheel cover
// ---------------------------------------------------------------------------
/**
 * A regulation aero cover is a NEARLY SOLID dished disc in the team's base
 * colour. It is not a wheel: there are no spokes, and from three metres you see
 * paint, not daylight. The slot ring opens 28 % of a narrow annulus, so every
 * web is 2.6x wider than the slot beside it.
 *
 *   COVER_SLOT_R0 / R1   0.640 .. 0.838 of RIM_RADIUS: a 45 mm vent ring out by
 *                        the flange. The hub boss inside and the outer 16 % of
 *                        the radius are solid.
 *   COVER_SLOT_HALF      angular half-width, rad. Pitch is 2pi/12 = 0.5236, so
 *                        2*0.074 / 0.5236 = 28 % open over an annulus that is
 *                        itself 30 % of the face area — 8 % of the cover opens.
 *   COVER_DISH           the face is pulled 14 mm inboard toward the hub and
 *   COVER_LIP            rolls 5.5 mm back out over the last 10 % of the radius.
 *                        That roll is what catches a rim highlight; without it a
 *                        flat plate has no form at all.
 */
// 12 mm of rim flange around a 217 mm cover is 5 % of the radius — nine pixels
// on the `wheel` crop, which is not a material, it is an outline. A real 2022
// cover sits well inside the flange: the bead seat, the safety hump and the
// flange land together are 25-30 mm of bare turned aluminium. 26 mm puts the
// machined ring at 11 % of the radius, which is where it reads as metal.
export const COVER_OUTER = RIM_RADIUS - 0.02 // 0.2086
const COVER_HUB_HOLE = 0.04
// 14 mm of dish across a 209 mm disc tilts the face by 7 degrees at its widest,
// not enough curvature for a reflection to move across it: every normal points
// within a few degrees of straight outboard, so the whole face samples one
// direction of the probe and shades to ONE value. That is the mechanism behind
// "no highlight anywhere on it" — the material was only half the story, the
// surface had no form for a highlight to sit on. 24 mm takes the edge tilt to
// 12-13 degrees, enough for the horizon to cut across the dish and for the arc
// to travel as the wheel moves. It is also what a real cover measures; they are
// noticeably concave in the pit lane.
//
// BUT NOT AS GEOMETRY. `ExtrudeGeometry` runs earcut on a 96-gon with thirteen
// holes in it, and earcut answers with long radial SLIVERS — single triangles
// spanning r = 0.03 to r = 0.20. Displacing their vertices onto a 24 mm dish
// leaves each sliver chording straight across the curve, and at 24 mm that chord
// error silhouettes as a hard wedge across the paint (visible at 2 o'clock in
// the first capture of this change). So the dish stays shallow in POSITION and
// the extra curvature is carried by the analytic normal instead — see
// COVER_NORMAL_CURVE. The silhouette of a wheel cover is a circle either way;
// the only thing the depth was ever for is the shading.
const COVER_DISH = 0.016
const COVER_LIP = 0.0015
const COVER_SLOTS = 12
// The slots were 0.525..0.822 R — 68 mm long on a 217 mm radius, i.e. a third of
// the way to the centre. At that length twelve of them read as twelve SPOKES
// however solid the paint between them is, because the eye reads the long thin
// dark bars, not the field they sit in. A real cover's vent ring is short and
// sits out near the flange.
// Anchored to COVER_OUTER, not to RIM_RADIUS: the cover shrank to make room for
// the flange, and a ring pinned to the rim would now sit on the lip.
const COVER_SLOT_R0 = COVER_OUTER * 0.66 // 0.1337
const COVER_SLOT_R1 = COVER_OUTER * 0.858 // 0.1738
const COVER_SLOT_HALF = 0.074 // 2*0.074/0.5236 = 28 % open, webs 2.5x
const COVER_SLOT_TWIST = 0.115

/** Outboard offset of the cover face at radius `r`, metres. */
function coverDish(r: number): number {
  const t = clamp(r / COVER_OUTER, 0, 1)
  return (
    -COVER_DISH * (1 - Math.pow(t, 1.9)) + COVER_LIP * smoothstep(0.9, 1.0, t)
  )
}

/**
 * How much steeper the cover SHADES than it is. `dishRadially` already replaces
 * the faceted lid normals with the exact normal of the surface of revolution, so
 * scaling the slope there cannot chord: it is a smooth, continuous normal field
 * over a nearly flat plate. 2.2 gives the shading of a 35 mm dish on 16 mm of
 * geometry — the curvature the reflection needs to sweep the horizon across the
 * face without the triangulation showing.
 */
const COVER_NORMAL_CURVE = 2.2

/** d(coverDish)/dr, central difference — used for the analytic dish normal. */
function coverDishSlope(r: number): number {
  return (coverDish(r + 1e-4) - coverDish(r - 1e-4)) / 2e-4
}

/**
 * Bend a flat extruded cover part onto the dish. The part is already rotated so
 * that +X is outboard and the (y, z) plane is the face, so this is a pure
 * function of radius and cannot shear the slot walls.
 *
 * The lid faces then get ANALYTIC normals. `ExtrudeGeometry` is non-indexed, so
 * `computeVertexNormals` produces per-triangle flat normals — and earcut
 * triangulates a 96-gon dish into long skinny slivers, which shaded as a dozen
 * visible flat plates rather than a turned surface. The dish is a surface of
 * revolution, so its normal is exactly `(1, -f'(r) * rhat)`; only the slot walls
 * and the bevel (group 1) keep the faceted normals, which is correct for them.
 */
function dishRadially(
  g: THREE.BufferGeometry,
  bias: number,
): THREE.BufferGeometry {
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    p.setX(i, p.getX(i) + bias + coverDish(Math.hypot(p.getY(i), p.getZ(i))))
  }
  p.needsUpdate = true
  g.computeVertexNormals()

  const n = g.attributes.normal
  const lids = g.groups.find((gr) => gr.materialIndex === 0) ?? {
    start: 0,
    count: p.count,
  }
  for (let i = lids.start; i < lids.start + lids.count; i++) {
    const y = p.getY(i),
      z = p.getZ(i)
    const r = Math.hypot(y, z)
    if (r < 1e-5) continue
    const s = n.getX(i) < 0 ? -1 : 1
    const k = -coverDishSlope(r) * COVER_NORMAL_CURVE
    const inv = s / Math.hypot(1, k)
    n.setXYZ(i, inv, inv * k * (y / r), inv * k * (z / r))
  }
  n.needsUpdate = true
  return g
}

/**
 * MACHINED AND USED, not moulded and clean.
 *
 * Injected at `roughnessmap_fragment` — `roughnessFactor` does not exist yet at
 * `color_fragment`, which is where the shade ramp above goes. Three things a
 * real cover has that a radial gradient does not: the turning marks left by the
 * tool (a fine circumferential corduroy, strongest out by the flange where the
 * surface speed was highest), a ring of witness marks at the twelve retaining
 * screws, and brake dust — a warm grey film that gets heavier toward the vent
 * ring, because that is where the air carrying it comes out. All three are
 * SURFACE, not paint: put them in the albedo and a machined part becomes a
 * printed one.
 */
export const COVER_ROUGH_GLSL = `
  {
    float r = vCoverR;
    float turn = sin(vCoverA * 190.0) * 0.5 + 0.5;
    float dust = smoothstep(0.30, 0.98, r)
      * (0.5 + 0.25 * sin(vCoverA * 11.0 + r * 26.0) + 0.25 * sin(vCoverA * 23.0 - r * 41.0));
    float bolts = smoothstep(0.034, 0.0, abs(r - 0.385))
                * smoothstep(0.62, 1.0, abs(sin(vCoverA * 3.0)));
    roughnessFactor = clamp(roughnessFactor
      + turn * 0.042 * smoothstep(0.25, 1.0, r)
      + dust * 0.085
      - bolts * 0.10, 0.03, 1.0);
  }
`

/**
 * The wheel-well gradient, as GLSL rather than as vertex colours.
 *
 * A dished cover sunk 40 mm inside a 720 mm tyre is DARKER and BLUER toward the
 * hub: the well shades it and what light does reach the recess is sky ambient,
 * not sun. Two occluders, not one — the well shades the hub, and the tyre's own
 * bead flange overhangs the last 14 % of the radius, which is the darkest band
 * on a real cover and the thing that stops the disc silhouetting as a sticker.
 *
 * IT CANNOT BE A VERTEX ATTRIBUTE. `ExtrudeGeometry` runs earcut, and earcut
 * triangulates a 96-gon with twelve slot holes into long radial SLIVERS: a
 * single triangle can span r = 0.03 to r = 0.21, so a per-vertex ramp gets
 * linearly interpolated across the whole radius and the face renders as a set of
 * hard straight bands. (That is visible in `shots/w1-crop2.png` — the horizontal
 * streaks across the paint.) Evaluated per fragment from the fragment's own
 * radius it is exact whatever the triangulation does.
 */
export const COVER_SHADE_GLSL = `
  {
    float r = vCoverR;
    // Brake dust again, in the albedo this time and only faintly: a used cover
    // is a shade paler and a shade less saturated out by the vents.
    float dust = smoothstep(0.36, 1.00, r)
      * (0.5 + 0.25 * sin(vCoverA * 11.0 + r * 26.0) + 0.25 * sin(vCoverA * 23.0 - r * 41.0));
    diffuseColor.rgb = mix(diffuseColor.rgb,
      vec3(dot(diffuseColor.rgb, vec3(0.35, 0.42, 0.23))) * 1.30 + vec3(0.006, 0.005, 0.004),
      dust * 0.10);
    // The recess is 14 mm deep in a 217 mm disc, not a cave: at a 0.34 floor
    // spread over 86 % of the radius the middle of the cover read as a black
    // hole with a bump in it. Keep the ramp tight and shallow, and let the
    // flange band carry the strong occlusion.
    float well = smoothstep(0.00, 0.40, r);
    // The outer band is no longer overhung by the tyre — the machined flange now
    // occupies that radius — so the hard 0.40 cut there was darkening the paint
    // for an occluder that has moved outboard of it.
    float flange = 1.0 - 0.22 * smoothstep(0.90, 1.04, r);
    float k = mix(0.74, 1.0, well) * flange;
    diffuseColor.rgb *= vec3(k, k * mix(1.05, 1.0, well), k * mix(1.18, 1.0, well));
  }
`

/** Rim barrel: the structural wheel, bead flanges seated on the tyre profile. */
export function buildRimBarrelGeometry(
  halfWidth: number,
): THREE.BufferGeometry {
  const parts = []
  const w = halfWidth * HALF_PROFILE[0][1] * -1 // bead seat, 0.93 * halfWidth

  const barrel = new THREE.CylinderGeometry(
    RIM_RADIUS - 0.005,
    RIM_RADIUS - 0.005,
    w * 2,
    48,
    1,
    true,
  )
  barrel.rotateZ(-Math.PI / 2)
  parts.push(barrel)

  // Bead flanges. `+X` is outboard for every wheel (meshes are mirrored).
  for (const s of [1, -1]) {
    const lip = new THREE.TorusGeometry(RIM_RADIUS - 0.006, 0.0125, 8, 48)
    lip.rotateY(Math.PI / 2)
    lip.translate(s * w, 0, 0)
    parts.push(lip)
  }

  // Drive hub the cover bolts to, plus the brake bell. It has to END INBOARD OF
  // THE COVER DISH: its 60 mm outboard face stood 7.5 mm proud of the dished
  // face and punched a black dark-metal disc through the middle of the cover.
  const hub = new THREE.CylinderGeometry(0.06, 0.052, 0.075, 20)
  hub.rotateZ(-Math.PI / 2)
  hub.translate(coverPlaneX(halfWidth) - 0.055, 0, 0)
  parts.push(hub)
  parts.push(buildBrakeBellGeometry())

  return mergeGeometries(parts)
}

/**
 * THE MACHINED RIM FLANGE — the bare metal between the cover lip and the tyre
 * bead.
 *
 * `COVER_OUTER` is 12 mm inside `RIM_RADIUS` and the cover's lip sits ~8 mm
 * inboard of the bead seat, so there is a real annulus of turned aluminium
 * around the whole cover on the actual car. Drawn by the barrel's `darkMetal` at
 * roughness 1.05 it was an unlit dark ring, and that is why the corner had no
 * bare metal in it anywhere.
 *
 * It matters out of all proportion to its area. A polished ring is the one
 * surface on a wheel whose normal sweeps a full 360 degrees of azimuth, so under
 * any light at all it throws a hot circumferential streak at two points and
 * stays dark everywhere else, and that streak is what tells the eye the wheel is
 * METAL and the disc in the middle of it is PAINT.
 *
 * Drawn as a separate mesh from the barrel purely so it can carry its own
 * material; it is 96-gon and adds ~380 triangles per corner.
 */
export function buildRimFlangeGeometry(
  halfWidth: number,
): THREE.BufferGeometry {
  const plane = coverPlaneX(halfWidth)
  const lip = plane + coverDish(COVER_OUTER) + 0.01 // outboard face of the cover
  const bead = halfWidth * 0.93 // where the tyre seats
  const parts = []

  // A CONE, not a flat annulus, and that is the whole trick. A flat ring has one
  // normal everywhere on it, so it shades to a single value and reads as a
  // painted outline. This is the INSIDE of a shallow funnel — the cover is
  // recessed 8 mm behind the bead, so what you see from outboard is the wall
  // sloping down to it — and its normal therefore points outboard AND inward,
  // which means the inward component sweeps a full 360 degrees of azimuth around
  // the wheel. One light source then lights one arc of the ring hard and leaves
  // the opposite arc black, and the arc travels as the car moves.
  //
  // DOUBLE SIDED, deliberately. `CylinderGeometry` winds an open cylinder normals
  // -OUT, i.e. away from the axis, so a funnel's visible inner wall is a back
  // face and FrontSide culling deletes the part completely. three flips the
  // shading normal by `gl_FrontFacing`, so DoubleSide gives the inward normal for
  // free rather than needing the geometry rebuilt inside out. (The same trap is
  // one sign away in every ring on this page: `RingGeometry` faces +Z, so
  // `rotateY(-PI/2)` aims it inboard and it vanishes.)
  const rise = Math.max(0.0035, Math.min(0.009, bead - lip - 0.001))
  const cone = new THREE.CylinderGeometry(
    RIM_RADIUS - 0.002,
    COVER_OUTER - 0.001,
    rise,
    96,
    1,
    true,
  )
  cone.rotateZ(-Math.PI / 2) // +Y (radiusTop) -> +X (outboard)
  cone.translate(lip + rise / 2, 0, 0)
  parts.push(cone)

  return mergeGeometries(parts)
}

/**
 * The mandated aero wheel cover: a near-solid dished disc, a narrow ring of
 * twelve turbine slots over the disc's friction band, twelve raised webs
 * between them and a rolled outer edge that tucks under the rim flange.
 *
 * The only thing you see daylight through is the slot ring, and behind that
 * sits the drum backplate — so what reads is the cherry-orange disc, not the
 * track. The centre-lock nut is captive BEHIND the flush cap and never shows.
 */
export function buildWheelCoverGeometry(
  halfWidth: number,
): THREE.BufferGeometry {
  const plane = coverPlaneX(halfWidth)
  const DEPTH = 0.01
  const parts = []
  const pitch = (Math.PI * 2) / COVER_SLOTS

  // --- dished face -------------------------------------------------------
  const shape = new THREE.Shape(circlePoly(COVER_OUTER, 96))
  shape.holes.push(new THREE.Path(circlePoly(COVER_HUB_HOLE, 20, 0, 0, true)))
  for (let i = 0; i < COVER_SLOTS; i++) {
    shape.holes.push(
      new THREE.Path(
        bladeSlot(
          COVER_SLOT_R0,
          COVER_SLOT_R1,
          i * pitch,
          COVER_SLOT_HALF,
          COVER_SLOT_TWIST,
          6,
        ),
      ),
    )
  }
  const face = new THREE.ExtrudeGeometry(shape, {
    depth: DEPTH,
    bevelEnabled: true,
    bevelThickness: 0.0016,
    bevelSize: 0.002,
    bevelSegments: 1,
    curveSegments: 2,
  })
  face.rotateY(Math.PI / 2) // extrude +Z -> +X (outboard)
  parts.push(dishRadially(face, plane))

  // --- rolled outer edge --------------------------------------------------
  // A short skirt running back inboard from the lip, closing the gap to the
  // bead flange. Without it the cover silhouettes as a disc floating in a hole.
  const SKIRT = 0.021
  const skirt = new THREE.CylinderGeometry(
    COVER_OUTER,
    COVER_OUTER - 0.0035,
    SKIRT,
    96,
    1,
    true,
  )
  skirt.rotateZ(-Math.PI / 2)
  skirt.translate(plane + coverDish(COVER_OUTER) + DEPTH - SKIRT / 2, 0, 0)
  parts.push(skirt)

  // --- raised webs --------------------------------------------------------
  // Shallow turbine vanes swelling ~2 mm out of the dish, one per web, filling
  // 55 % of the web so a slot never touches one. The cover's only relief: a
  // soft ridge on a solid face reads nothing like a through-spoke.
  for (let i = 0; i < COVER_SLOTS; i++) {
    const aMid = i * pitch + pitch / 2 + COVER_SLOT_TWIST * 0.5
    const fin = new THREE.ExtrudeGeometry(
      new THREE.Shape(
        bladeSlot(
          COVER_SLOT_R0 - 0.002,
          COVER_SLOT_R1 + 0.006,
          aMid,
          0.046,
          COVER_SLOT_TWIST,
          6,
        ),
      ),
      {
        // Almost all bevel and only 1.6 mm of wall: a soft swell in the paint,
        // not a rib. At 3.4 mm they threw twelve hard shadows and the cover read
        // as a twelve-spoke alloy again, in red.
        depth: 0.0016,
        bevelEnabled: true,
        bevelThickness: 0.0011,
        bevelSize: 0.0038,
        bevelSegments: 2,
        curveSegments: 2,
      },
    )
    fin.rotateY(Math.PI / 2)
    parts.push(dishRadially(fin, plane + DEPTH - 0.0008))
  }

  // --- flush captive centre cap ------------------------------------------
  // Flush: 4 mm of total relief. It reads as a machined cap sitting IN the dish,
  // where the old 43 mm hex read as a road-car centre lock sitting on top of it.
  const capX = plane + coverDish(0.03) + DEPTH

  // NO HUB BOSS. A 3.5 mm machined step at r = 0.062..0.092 was tried to break
  // up the soft dark patch where the dish bottoms out; at this camera
  // obliquity its side wall projected into a fat drum on the paint — it cost
  // more than the smudge did.
  const collar = new THREE.CylinderGeometry(0.0555, 0.058, 0.0055, 32)
  collar.rotateZ(-Math.PI / 2)
  collar.translate(capX - 0.0002, 0, 0)
  parts.push(collar)

  // A SOCKET, not a dome. A convex dome in body paint shades exactly like the
  // dish around it and adds no material change at the one point of the wheel
  // the eye goes to first. What is actually there on the car is a RECESS with an
  // anodised titanium nut at the bottom — and a recess is worth having because
  // its wall is a cone, so it always carries a bright arc on one side and a hard
  // shadow on the other whatever the light does.
  //
  // The wall stays in cover paint (it is part of the moulding); only the nut
  // and its clip are metal, and they live in `buildWheelNutGeometry`.
  const SOCKET_R = 0.0435,
    SOCKET_DEPTH = 0.0068
  const wall = new THREE.CylinderGeometry(
    SOCKET_R,
    SOCKET_R - 0.0055,
    SOCKET_DEPTH,
    32,
    1,
    true,
  )
  wall.rotateZ(-Math.PI / 2)
  wall.translate(capX + 0.0028 - SOCKET_DEPTH / 2, 0, 0)
  parts.push(wall)

  // The land between the collar's outer edge and the socket mouth.
  const land = new THREE.RingGeometry(SOCKET_R, 0.0555, 32, 1)
  land.rotateY(Math.PI / 2)
  land.translate(capX + 0.0028, 0, 0)
  parts.push(land)

  return mergeGeometries(parts)
}

/**
 * Exposed metal wheel furniture. A modern F1 corner shows six cover retaining
 * bolts and nothing else — the centre-lock nut is a captive part sitting
 * INBOARD of the cap, so it is modelled where it really is and never seen proud
 * of the cover.
 */
export function buildWheelNutGeometry(halfWidth: number): THREE.BufferGeometry {
  const parts = []
  const plane = coverPlaneX(halfWidth)

  // Retaining bolts, sunk into the dish around the cap. At 5.8 mm standing
  // 1.5 mm proud they caught a specular each and rendered as six blown white
  // dots on the paint; halved and dropped flush they read as fasteners at 1 m
  // and as nothing at 5 m, which is what they do on the car.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.26
    const r = 0.08
    const b = new THREE.CylinderGeometry(0.004, 0.004, 0.0055, 6)
    b.rotateZ(-Math.PI / 2)
    b.translate(plane + coverDish(r) + 0.0095, Math.cos(a) * r, Math.sin(a) * r)
    parts.push(b)
  }

  // THE CENTRE-LOCK NUT, sitting at the bottom of the cover's socket.
  //
  // A hex, because that is what it is, but SUNK: its outboard face is 1.4 mm
  // below the socket mouth, so the six flats read as a machined hexagon in
  // anodised titanium down a hole rather than as a proud hex standing off the
  // face. Six flats also means six different normals, so at any light angle two
  // of them are lit hard and two are in shadow — the specular event this part
  // exists to provide.
  // MUST match `buildWheelCoverGeometry`'s capX, which is measured from the
  // OUTBOARD face of the extrusion — i.e. it includes the cover's 10 mm DEPTH.
  // Without it the nut sits a centimetre behind the paint and never shows.
  const capX = plane + coverDish(0.03) + 0.01
  const NUT_R = 0.0345
  const nut = new THREE.CylinderGeometry(NUT_R, NUT_R * 0.97, 0.02, 6)
  nut.rotateZ(-Math.PI / 2)
  nut.rotateX(0.26)
  nut.translate(capX - 0.006, 0, 0)
  parts.push(nut)

  // Its retaining clip: a wire circlip lying across the nut face. Two hundred
  // triangles, and it is the difference between "a hexagon" and "a fastener".
  const clip = new THREE.TorusGeometry(
    NUT_R * 0.8,
    0.0022,
    6,
    28,
    Math.PI * 1.62,
  )
  clip.rotateY(Math.PI / 2)
  clip.translate(capX + 0.0038, 0, 0)
  parts.push(clip)

  return mergeGeometries(parts)
}

/**
 * 328 mm carbon-carbon disc — 0.164 m radius against RIM_RADIUS 0.2286, so it
 * fills 72 % of the 457 mm rim opening, as a real front corner does.
 */
export const DISC_RADIUS = 0.164
/** Fraction of DISC_RADIUS where the pad actually sweeps. */
export const DISC_BAND_IN = 0.615

/** Carbon-carbon brake disc: a drilled annulus (real through-holes so the heat
 * glow reads through the wheel-cover slots) plus the mounting bell. */
export function buildBrakeDiscGeometry(high: boolean): THREE.BufferGeometry {
  const rOuter = DISC_RADIUS,
    rInner = 0.098,
    thick = 0.032
  const parts = []

  const shape = new THREE.Shape(circlePoly(rOuter, 84))
  shape.holes.push(new THREE.Path(circlePoly(rInner, 40, 0, 0, true)))

  if (high) {
    // Two staggered rings of cooling drillings.
    for (const [radius, count, phase] of [
      [0.1165, 40, 0],
      [0.144, 48, 0.5],
    ]) {
      for (let i = 0; i < count; i++) {
        const a = ((i + phase) / count) * Math.PI * 2
        shape.holes.push(
          new THREE.Path(
            circlePoly(
              0.0058,
              7,
              Math.cos(a) * radius,
              Math.sin(a) * radius,
              true,
            ),
          ),
        )
      }
    }
  }

  const disc = new THREE.ExtrudeGeometry(shape, {
    depth: thick,
    bevelEnabled: false,
  })
  disc.translate(0, 0, -thick / 2)
  disc.rotateY(Math.PI / 2)
  parts.push(disc)

  return mergeGeometries(parts)
}

/** The top-hat the disc hangs off. Kept OUT of the disc mesh: only the
 * friction band glows, and a bell that glowed with it would kill the effect. */
function buildBrakeBellGeometry(): THREE.BufferGeometry {
  const parts = []
  const bell = new THREE.CylinderGeometry(0.058, 0.066, 0.06, 20, 1, true)
  bell.rotateZ(-Math.PI / 2)
  bell.translate(-0.03, 0, 0)
  parts.push(bell)
  const web = new THREE.RingGeometry(0.062, 0.101, 24, 1)
  web.rotateY(Math.PI / 2)
  parts.push(web)
  // Drive pegs into the disc's inner diameter.
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2
    const peg = new THREE.BoxGeometry(0.03, 0.018, 0.014)
    peg.translate(0, 0.104, 0)
    peg.rotateX(a)
    parts.push(peg)
  }
  return mergeGeometries(parts)
}

/** Six-piston monobloc caliper, clamped over the top-rear of the disc. */
export function buildCaliperGeometry(side: number): THREE.BufferGeometry {
  const parts = []
  const R = 0.17
  const body = new THREE.BoxGeometry(0.086, 0.13, 0.058)
  body.translate(0, R, -0.036)
  parts.push(body)
  const bridge = new THREE.BoxGeometry(0.068, 0.13, 0.052)
  bridge.translate(0, R, 0.038)
  parts.push(bridge)
  const spine = new THREE.BoxGeometry(0.06, 0.046, 0.14)
  spine.translate(0, R + 0.046, 0)
  parts.push(spine)
  // Piston bosses.
  for (let i = 0; i < 3; i++) {
    for (const s of [-1, 1]) {
      const p = new THREE.CylinderGeometry(0.019, 0.019, 0.018, 12)
      p.rotateZ(Math.PI / 2)
      p.translate(s * 0.048, R - 0.004, -0.038 + i * 0.038)
      parts.push(p)
    }
  }
  // Brake line union.
  const line = new THREE.CylinderGeometry(0.006, 0.006, 0.06, 8)
  line.rotateX(Math.PI / 2)
  line.translate(0, R + 0.056, -0.046)
  parts.push(line)

  const g = mergeGeometries(parts)
  g.translate(side * 0.01, 0, 0)
  return g
}

/** Machined upright: hub carrier with top/bottom clevises and a steering arm. */
export function buildUprightGeometry(front: boolean): THREE.BufferGeometry {
  const parts = []
  const main = new THREE.CylinderGeometry(0.058, 0.058, 0.072, 16)
  main.rotateZ(Math.PI / 2)
  parts.push(main)

  const web = new THREE.BoxGeometry(0.048, 0.25, 0.07)
  parts.push(web)

  for (const s of [1, -1]) {
    const clevis = new THREE.BoxGeometry(0.062, 0.058, 0.086)
    clevis.translate(0, s * 0.132, 0)
    parts.push(clevis)
    const pin = new THREE.CylinderGeometry(0.011, 0.011, 0.08, 10)
    pin.rotateX(Math.PI / 2)
    pin.translate(0, s * 0.132, 0)
    parts.push(pin)
  }

  // Steering / toe-link arm.
  const arm = new THREE.BoxGeometry(0.04, 0.048, 0.075)
  arm.translate(0, -0.03, front ? -0.09 : 0.09)
  parts.push(arm)

  return mergeGeometries(parts)
}

/** Brake drum assembly: the inboard fairing that ducts air over the disc, the
 * outer fence that seals the wake, an inlet scoop and the internal vanes. */
export function buildBrakeDuctGeometry(
  side: number,
  front: boolean,
  high: boolean,
  halfWidth: number,
): THREE.BufferGeometry {
  const parts = []
  const out = side // +1 towards the outside of the car
  const inner = -out * (halfWidth * 0.86) // inboard face of the wheel
  const fore = front ? -1 : 1
  // The drum wraps 1.72*pi. At 1.30*pi its mouth sat on the rear-upper sector,
  // exactly where a front-outboard camera looks THROUGH the cover slot ring — so
  // the aperture showed sky.
  const T0 = Math.PI * 0.14,
    TL = Math.PI * 1.72

  const drum = new THREE.CylinderGeometry(
    0.194,
    0.194,
    0.15,
    40,
    1,
    true,
    T0,
    TL,
  )
  drum.rotateZ(-Math.PI / 2)
  drum.translate(-out * 0.02, 0, 0)
  parts.push(drum)

  // Inner liner. An open-ended cylinder only has outward normals, so from
  // outboard — looking through the cover slots at the far wall of the drum — the
  // drum was backface-culled and contributed nothing. The liner is the surface
  // seen inside the aperture.
  const liner = flipFaces(
    new THREE.CylinderGeometry(0.1925, 0.1925, 0.148, 40, 1, true, T0, TL),
  )
  liner.rotateZ(-Math.PI / 2)
  liner.translate(-out * 0.02, 0, 0)
  parts.push(liner)

  // FULL-CIRCLE BACKPLATE. The single thing that stops the wheel reading as a
  // hole: behind the disc there is dark carbon in every direction, so the slot
  // ring frames a glowing disc against a shadowed drum instead of daylight.
  // Two rings back to back — RingGeometry is single sided and the wheel is seen
  // from both flanks.
  for (const n of [1, -1]) {
    const plate = new THREE.RingGeometry(0.022, 0.1945, 48, 1)
    plate.rotateY((n * out * Math.PI) / 2)
    plate.translate(-out * (0.093 + (n > 0 ? 0 : 0.0015)), 0, 0)
    parts.push(plate)
  }

  // --- outboard shroud -----------------------------------------------------
  // MEASURED FROM THE FRAME, not assumed: at `wheel` the cover's slot ring was
  // showing the yellow caliper and a lit background patch straight through it.
  // The backplate is 215 mm behind the cover face, and a sight line into a slot
  // is oblique — at 25 deg it drifts 100 mm radially over that distance, so it
  // clears the drum mouth (r 0.194) and the plate edge alike and comes out in
  // daylight. Nothing 200 mm back can close a 6 mm slit; the closure has to sit
  // just behind the slits.
  //
  // So: a top-hat backing 30-86 mm inboard of the cover face, full circle, from
  // the barrel bore right across to the hub. Every slot now looks into a
  // shadowed conical recess about 40 mm deep — real machined depth — and because
  // this is the DUCT material it carries the disc's radial glow bleed, which is
  // what reads through a spinning slot ring. You never see the disc itself
  // through a 6 mm slit at 120 mm; you see the drum interior it is cooking.
  const sx = (d: number): number => out * (halfWidth * 0.8 - d)
  const SHROUD = [
    [0.2085, 0.118, 0.03, 0.068],
    [0.118, 0.02, 0.068, 0.086],
  ]
  for (const [rA, rB, dA, dB] of SHROUD) {
    // `rotateZ(-pi/2)` puts radiusTop at +X, so the OUTBOARD radius has to be
    // handed to `radiusTop` on the +X side and to `radiusBottom` on the -X side.
    // Mirroring with `scale(-1,1,1)` instead would invert the winding.
    const cone = new THREE.CylinderGeometry(
      out > 0 ? rA : rB,
      out > 0 ? rB : rA,
      Math.abs(sx(dA) - sx(dB)),
      56,
      1,
      true,
    )
    cone.rotateZ(-Math.PI / 2)
    cone.translate(sx((dA + dB) / 2), 0, 0)
    parts.push(cone)
  }

  // Twelve shallow ribs on the shroud cone, clocked half a pitch off the cover
  // slots so a slot always frames a rib edge rather than dead flat carbon. This
  // is the only structure in the aperture when the brakes are cold.
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + Math.PI / 12
    const rib = new THREE.BoxGeometry(0.04, 0.088, 0.0075)
    rib.translate(0, 0.163, 0)
    rib.rotateX(a)
    rib.translate(out * (halfWidth * 0.8 - 0.052), 0, 0)
    parts.push(rib)
  }

  // Inboard fence plate — the visible carbon "cake tin" behind the wheel.
  const fence = new THREE.BoxGeometry(0.011, 0.3, 0.33)
  fence.translate(inner - out * 0.012, -0.01, fore * 0.015)
  parts.push(fence)

  // --- forward-facing inlet ------------------------------------------------
  // The most recognisable front-corner detail after the wishbones, and it was
  // previously a box buried at |z| = 0.18 — INSIDE a tyre of radius 0.36, so it
  // could never be seen. It has to reach past the tyre's leading edge
  // (|z| = 0.34 at this height) and sit inboard of the inner sidewall: in the
  // gap between tyre and floor, where a real duct mouth lives.
  const mouthRing = (
    z: number,
    cx: number,
    cy: number,
    w: number,
    h: number,
    k: number,
  ): THREE.Vector3[] => {
    const pts = []
    const N = 14
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2
      const ca = Math.cos(a),
        sa = Math.sin(a)
      const s = 1 / Math.pow(Math.abs(ca) ** k + Math.abs(sa) ** k, 1 / k)
      pts.push(new THREE.Vector3(cx + ca * s * w, cy + sa * s * h, z))
    }
    return pts
  }
  const sections = [
    mouthRing(fore * 0.392, inner - out * 0.034, -0.048, 0.04, 0.072, 3.4),
    mouthRing(fore * 0.33, inner - out * 0.03, -0.05, 0.043, 0.074, 3.2),
    mouthRing(fore * 0.235, inner - out * 0.02, -0.056, 0.048, 0.07, 2.8),
    mouthRing(fore * 0.13, inner + out * 0.004, -0.062, 0.052, 0.062, 2.4),
    mouthRing(fore * 0.04, inner + out * 0.03, -0.058, 0.052, 0.056, 2.2),
  ]
  // `loft` winds by (ring tangent) x (row direction); the rings are CCW in XY,
  // so the rows must run in +Z for the normals to face out.
  if (fore > 0) sections.reverse()
  const inlet = loft(sections, { closed: true, caps: false })
  inlet.computeVertexNormals() // `mergeGeometries` needs every part to carry them
  parts.push(inlet)

  // Bell-mouth lip and the mouth splitter, so the inlet reads as an opening.
  const lip = new THREE.TorusGeometry(0.056, 0.0055, 6, 20)
  lip.scale(0.76, 1.3, 1)
  lip.translate(inner - out * 0.034, -0.048, fore * 0.392)
  parts.push(lip)
  const splitter = new THREE.BoxGeometry(0.062, 0.006, 0.07)
  splitter.translate(inner - out * 0.032, -0.048, fore * 0.36)
  parts.push(splitter)

  if (high) {
    // Internal turning vanes, spread over the full wrap and pushed out to
    // r = 0.170 so they sit directly behind the cover's slot ring and read as
    // machined depth through it.
    for (let i = 0; i < 9; i++) {
      const a = T0 + TL * ((i + 0.5) / 9)
      const v = new THREE.BoxGeometry(0.108, 0.048, 0.008)
      v.translate(0, 0.17, 0)
      v.rotateX(a + Math.PI / 2)
      v.rotateY(out * 0.22)
      v.translate(-out * 0.03, 0, 0)
      parts.push(v)
    }
    // Louvres on the inboard fence.
    for (let i = 0; i < 4; i++) {
      const w = new THREE.BoxGeometry(0.048, 0.007, 0.075)
      w.translate(0, -0.075 + i * 0.055, fore * 0.075)
      w.rotateZ(out * 0.14)
      w.translate(inner - out * 0.04, 0, 0)
      parts.push(w)
    }
  }

  return mergeGeometries(parts)
}

/**
 * A unit-length aerofoil-section suspension member along +Y, chord along +Z.
 * Real F1 wishbones are teardrop fairings, not tubes — most of the reason the
 * linkage reads as a racing car rather than a toy.
 */
export function buildAeroLinkGeometry(
  chord: number,
  thick: number,
): THREE.BufferGeometry {
  const N = 9
  const ring: number[][] = []
  const yt = (u: number): number =>
    thick *
    (1.4845 * Math.sqrt(u) -
      0.63 * u -
      1.758 * u * u +
      1.4215 * u ** 3 -
      0.5075 * u ** 4)
  for (let i = 0; i < N; i++) {
    const u = 0.5 - 0.5 * Math.cos((i / (N - 1)) * Math.PI)
    ring.push([yt(u), (u - 0.34) * chord])
  }
  for (let i = N - 2; i >= 1; i--) {
    const u = 0.5 - 0.5 * Math.cos((i / (N - 1)) * Math.PI)
    ring.push([-yt(u), (u - 0.34) * chord])
  }

  const M = ring.length
  const pos: number[] = [],
    uv: number[] = [],
    idx: number[] = []
  for (let r = 0; r < 2; r++) {
    for (let i = 0; i < M; i++) {
      pos.push(ring[i][0], r, ring[i][1])
      uv.push(i / M, r)
    }
  }
  for (let i = 0; i < M; i++) {
    const a = i,
      b = (i + 1) % M,
      c = M + i,
      d = M + ((i + 1) % M)
    idx.push(a, c, b, b, c, d)
  }
  // Caps.
  const base = pos.length / 3
  for (let r = 0; r < 2; r++) {
    for (let i = 0; i < M; i++) {
      pos.push(ring[i][0], r, ring[i][1])
      uv.push(0.5, 0.5)
    }
  }
  for (let r = 0; r < 2; r++) {
    const o = base + r * M
    for (let i = 1; i < M - 1; i++) {
      if (r === 0) idx.push(o, o + i + 1, o + i)
      else idx.push(o, o + i, o + i + 1)
    }
  }

  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

/** Irregular rubber marble picked up off-line, instanced around the shoulder. */
export function buildMarbleGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 1)
  const rng = makeRng(hashSeed('wheels/marble'))
  const pos = g.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const k = 0.72 + rng() * 0.55
    pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k * 0.8, pos.getZ(i) * k)
  }
  g.computeVertexNormals()
  return g
}

/** Angularly averaged rim, used as a cheap rotation-blur overlay. */
export function blurTexture(): THREE.Texture {
  return assets.texture('wheels/blur', () => {
    const N = 256,
      R = N / 2
    const { c, x } = canvas2d(N, N)
    x.clearRect(0, 0, N, N)
    const rings: [number, number, string][] = [
      [0.0, 0.2, 'rgba(150,152,158,0.00)'],
      [0.2, 0.3, 'rgba(120,122,130,0.55)'],
      [0.3, 0.36, 'rgba(60,62,68,0.75)'],
      [0.36, 0.76, 'rgba(96,98,106,0.62)'],
      [0.76, 0.92, 'rgba(150,153,160,0.80)'],
      [0.92, 0.99, 'rgba(190,193,200,0.92)'],
    ]
    for (const [a, b, col] of rings) {
      x.fillStyle = col
      x.beginPath()
      x.arc(R, R, b * R, 0, Math.PI * 2)
      x.arc(R, R, a * R, 0, Math.PI * 2, true)
      x.fill()
    }
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    return t
  })
}

// ---------------------------------------------------------------------------
// Blackbody ramp for the carbon discs
// ---------------------------------------------------------------------------

/**
 * Absolute EXPOSED radiance of the friction band, [t, r, g, b].
 *
 * Carbon-carbon at working temperature is ~1000-1300 K: DEEP ORANGE. It never
 * goes white; a white brake disc is a 3000 K tungsten filament. A near-white
 * peak (the old `(1, 0.82, 0.56) x 9.5`) clipped by ACES into a colourless
 * blob, which is the entire point of a heat ramp thrown away.
 *
 * Peak here is (2.55, 0.72, 0.09), luminance 1.06 — it sits just UNDER the 1.25
 * bloom threshold in luminance while its red channel is 2x over it, so the ring
 * blooms red-orange and the green/blue channels never clip. `postfx` authors the
 * threshold in exposed units, so these are exposed units too.
 */
const HEAT_RAMP = [
  [0.0, 0.0, 0.0, 0.0],
  [0.22, 0.09, 0.004, 0.001],
  [0.42, 0.42, 0.026, 0.003],
  [0.62, 0.98, 0.096, 0.01],
  [0.82, 1.68, 0.3, 0.03],
  [1.0, 2.55, 0.72, 0.09],
]

const _heat = new THREE.Color()

/** Sample HEAT_RAMP into `out` (linear-sRGB radiance). */
function heatRadiance(t01: number, out: THREE.Color): THREE.Color {
  const t = clamp(t01, 0, 1)
  let i = 0
  while (i < HEAT_RAMP.length - 2 && t > HEAT_RAMP[i + 1][0]) i++
  const a = HEAT_RAMP[i],
    b = HEAT_RAMP[i + 1]
  const k = (t - a[0]) / (b[0] - a[0] || 1)
  return out.setRGB(
    lerp(a[1], b[1], k),
    lerp(a[2], b[2], k),
    lerp(a[3], b[3], k),
    THREE.LinearSRGBColorSpace,
  )
}

/**
 * Drive one disc's heat. The glow is RADIAL and lives in the shader (see
 * `_discMaterial`): the bell is near-black, the pad sweep is the hot ring, and
 * the outer 7 % sheds into the airstream. The two uniforms are the radiance at
 * the hottest point and at the cooler shoulders of the band — sampling the same
 * ramp at 0.60 t gives the shoulder colour for free, so the ring always has an
 * orange-to-cherry gradient across it rather than one flat colour.
 */
export function applyHeat(
  material: THREE.MeshPhysicalMaterial,
  t01: number,
  glazes = true,
): void {
  const t = clamp(t01, 0, 1)
  const u = material.userData.heatUniforms
  if (u) {
    heatRadiance(t, _heat)
    u.uGlowHot.value.copy(_heat)
    heatRadiance(t * 0.6, _heat)
    u.uGlowCool.value.copy(_heat)
  }
  material.userData.heat = t
  // Hot carbon also loses its matte look as the surface glazes. A duct fairing
  // taking the same heat signal does NOT — it is a cold carbon part.
  if (glazes) material.roughness = 0.72 - t * 0.24
}

// ---------------------------------------------------------------------------
// Link orientation
// ---------------------------------------------------------------------------

export const _a = new THREE.Vector3()
export const _b = new THREE.Vector3()
const _dir = new THREE.Vector3()
const _side = new THREE.Vector3()
const _chord = new THREE.Vector3()
const _m = new THREE.Matrix4()
export const _up = new THREE.Vector3(0, 1, 0)
const _flow = new THREE.Vector3(0, 0, -1) // car-local airflow direction

/**
 * Place a unit link between two points with its aerofoil chord aligned to the
 * airflow (car -Z) rather than an arbitrary roll.
 */
export function orientLink(
  mesh: THREE.Object3D,
  from: THREE.Vector3,
  to: THREE.Vector3,
): void {
  _dir.subVectors(to, from)
  const len = _dir.length() || 1e-4
  _dir.divideScalar(len)
  _chord.copy(_flow).addScaledVector(_dir, -_flow.dot(_dir))
  if (_chord.lengthSq() < 1e-6)
    _chord.set(1, 0, 0).addScaledVector(_dir, -_dir.x)
  _chord.normalize()
  _side.crossVectors(_dir, _chord).normalize()
  _m.makeBasis(_side, _dir, _chord)
  mesh.position.copy(from)
  mesh.quaternion.setFromRotationMatrix(_m)
  mesh.scale.set(1, len, 1)
}

// ---------------------------------------------------------------------------

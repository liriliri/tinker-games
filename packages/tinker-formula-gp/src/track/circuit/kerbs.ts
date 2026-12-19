/**
 * Kerbs: the painted, sausage and astro rumble strips along the track edge.
 */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { concrete } from 'tinker-share/textures/road/concrete'
import { grass } from 'tinker-share/textures/terrain/grass'
import { hashSeed, makeRng } from 'tinker-share/textures/share/noise'
import { kerbStripe } from 'tinker-share/textures/road/kerbStripe'
import {
  cloneMaps,
  mapsToMaterial,
  setRepeat,
} from 'tinker-share/textures/share/surface'
import { clamp, lerp, smoothstep } from 'tinker-share/lib/math'

import { KERB_TILE, VERGE } from './layout'
import type {
  KerbProfilePoint,
  KerbRow,
  RibbonBuffer,
  RibbonProfilePoint,
  Sample,
} from './types'
import type { Circuit } from '.'
export const circuitKerbsPart = {
  /**
   * Painted kerbs, sausage kerbs, negative kerbs and astroturf, one merged mesh
   * each. Kerbs exist only where a corner asks for one, and always sit on the
   * racing surface's own edge (which varies with `sample.width`).
   *
   * A KERB IS PRECAST UNITS, NOT A PAINTED RIBBON. This used to be one smooth
   * ribbon with a red/white texture, and it read as exactly that: a flat painted
   * strip with 5 px soft stripe edges, because a mip-filtered colour band cannot
   * be sharp and a smooth ribbon has no shadow line anywhere on it. It is now
   * ~0.9 m concrete units laid end to end with a real recessed joint between
   * them, the red and white carried by VERTEX COLOUR (infinitely sharp at any
   * distance, any mip level) and a per-unit settle so no two units sit exactly
   * flush. The 150 mm serrations are real rows in the ribbon, the outboard face
   * is a 58 deg wall rather than an apron, and the mesh casts shadow so the
   * serrations shadow themselves.
   *
   * EXTENTS. Real circuits kerb the apex and the first 30-60 m of exit and leave
   * everything else as a white line on tarmac. Laying an apex kerb across a full
   * 300 m fillet plus a 190 m exit kerb, as this did, put an unbroken candy
   * stripe down both sides of every wide shot and made it the dominant graphic
   * element in the frame. The apex kerb is now a <=115 m window around the apex,
   * the exit kerb is clamp(len*0.3 + 25, 25, 70), entry kerbs are chicane- and
   * hairpin-only, and corners above a 300 m radius get no kerb at all.
   */

  _buildKerbs(this: Circuit): THREE.Group {
    const group = new THREE.Group()
    group.name = 'Kerbs'
    const n = this.samples.length
    const hw = this.halfWidth
    const rng = makeRng(hashSeed('track/kerb-units'))

    const painted: RibbonBuffer = { pos: [], uv: [], col: [], idx: [], base: 0 }
    const sausage: RibbonBuffer = { pos: [], uv: [], col: [], idx: [], base: 0 }
    const negative: RibbonBuffer = {
      pos: [],
      uv: [],
      col: [],
      idx: [],
      base: 0,
    }
    const astro: RibbonBuffer = { pos: [], uv: [], col: [], idx: [], base: 0 }
    const tmp = new THREE.Vector3()
    const scratch: Sample = {
      s: 0,
      position: new THREE.Vector3(),
      tangent: new THREE.Vector3(),
      right: new THREE.Vector3(),
      up: new THREE.Vector3(),
      curvature: 0,
      banking: 0,
      racing: 0,
      width: 0,
      corner: -1,
    }

    // Drop of the road ribbon below the crown baseline at |lat|. MUST match
    // _buildRoad's `droop` or the kerb's outer flange floats above the asphalt
    // and you can see under it at grazing angles.
    const droopAt = (al: number): number =>
      clamp(VERGE / 22, 0, 1) * 0.85 * clamp((al - hw) / VERGE, 0, 1)

    /**
     * Extrude `profile` (lateral offset from the track edge, height above it)
     * along the arc from sA to sB on `side`. `tint` shades the paint where the
     * cars actually run over it.
     */
    const ribbon = (
      buf: RibbonBuffer,
      sA: number,
      sB: number,
      side: number,
      profile: RibbonProfilePoint[],
      tileMetres: number,
      tintFn: ((t: number) => number) | null,
    ): void => {
      const iA = Math.round(this.wrapS(sA) / this.step)
      let span = Math.round(
        ((this.wrapS(sB) - this.wrapS(sA) + this.length) % this.length) /
          this.step,
      )
      if (span < 5) return
      span = Math.min(span, n - 2)
      const pc = profile.length
      const fadeRows = Math.min(9, Math.floor(span / 3))

      for (let r = 0; r <= span; r++) {
        const sm = this.samples[(iA + r) % n]
        const dist = (iA + r) * this.step
        const fade = clamp(Math.min(r, span - r) / Math.max(1, fadeRows), 0, 1)
        const smoothFade = fade * fade * (3 - 2 * fade)
        const t = tintFn ? tintFn(r / span) : 1
        for (let c = 0; c < pc; c++) {
          const p = profile[c]
          const lat = side * (sm.width + p.lat)
          tmp.copy(sm.position).addScaledVector(sm.right, lat)
          tmp.y += this._crossSlope(sm, lat) + p.h * smoothFade
          buf.pos.push(tmp.x, tmp.y, tmp.z)
          buf.uv.push(dist / tileMetres, p.v)
          buf.col.push(t, t, t)
        }
      }
      for (let r = 0; r < span; r++) {
        for (let c = 0; c < pc - 1; c++) {
          const i0 = buf.base + r * pc + c
          const i1 = i0 + 1,
            i2 = i0 + pc,
            i3 = i2 + 1
          if (side > 0) buf.idx.push(i0, i1, i2, i1, i3, i2)
          else buf.idx.push(i0, i2, i1, i1, i2, i3)
        }
      }
      buf.base += (span + 1) * pc
    }

    // One precast unit's cross-section. `tint` darkens the faces that are not
    // painted (the outer face and the flange), `skirt` means "follow the road
    // surface at this lateral offset, this far below it".
    //
    // The inner edge runs 5 cm UNDER the road ribbon at +4 mm with the material
    // on a negative polygonOffset, so the asphalt/kerb junction cannot open a
    // sliver: an earlier profile ended 30 cm outboard at h = -75 mm, which dips
    // below the asphalt plane, and the green verge behind it showed through the
    // undercut as a lime line along the highest-contrast edge in the frame.
    //
    // THE OUTBOARD FACE IS THE WHOLE POINT AND IT MUST BE NEARLY VERTICAL.
    // Round 4's profile fell from the top face to the run-off over 120 mm — a
    // 20 deg apron, which is a RAMP, not a kerb. Every camera angle that matters
    // (broadcast tower, chase, hero orbit) sees the kerb from outside the corner,
    // so that apron was the largest thing on it and it lit almost exactly like
    // the tarmac beside it: a red-and-white decal at road height, three rounds
    // running. Columns 4 and 5 now drop 80 % of the kerb's height over 25 mm —
    // a 58 deg face that is in shadow whenever the sun is not directly on it,
    // carries its own dark tint, and puts a hard step at the outer edge that the
    // silhouette can break against.
    const kerbProfile = (width: number, height: number): KerbProfilePoint[] => [
      // 0  inner lip, tucked UNDER the road ribbon
      { lat: -0.05, h: 0.004, v: 0.0, tint: 0.8 },
      // 1  chamfered leading arris — what a tyre actually climbs
      { lat: 0.045, h: height * 0.42, v: 0.06, tint: 1 },
      // 2  top of the climb
      { lat: 0.165, h: height * 0.96, v: 0.17, tint: 1 },
      // 3  top face, crowned so it sheds water outboard
      { lat: width * 0.6, h: height, v: 0.54, tint: 1 },
      // 4  outer arris = the TOP of the vertical face
      { lat: width, h: height * 0.93, v: 0.88, tint: 0.97 },
      // 5  foot of the vertical face: 80 % of the height over 25 mm
      { lat: width + 0.025, h: height * 0.13, v: 0.99, tint: 0.5 },
      // 6  concrete haunch, tucked under the run-off apron
      { lat: width + 0.155, skirt: -0.01, v: 0.94, tint: 0.32 },
    ]

    /**
     * Astroturf: the strip that terminates a kerb run at each end, so the kerb
     * stops instead of being cut off square. `taperAt` is which end runs out to
     * nothing (-1 = the sA end, +1 = the sB end).
     *
     * This is deliberately NOT a `ribbon`: a constant-width strip of flat green
     * abutting the tarmac reads as a painted rectangle three metres from the
     * lens, which is what the chase frame showed. It has to narrow to a point
     * away from the kerb, and it has to carry the grass tile at its real world
     * scale (u AND v in units of the 3 m `grass.create()` tile) or it magnifies into an
     * untextured slab.
     */
    const astroRun = (
      sA: number,
      sB: number,
      side: number,
      width: number,
      taperAt: number,
    ): void => {
      const spanM =
        (this.wrapS(sB) - this.wrapS(sA) + this.length) % this.length
      if (spanM < 2 || spanM > 60) return
      const steps = Math.max(4, Math.round(spanM / 1.5))
      for (let r = 0; r <= steps; r++) {
        const t = r / steps
        const d = spanM * t
        const sm = this.sampleAt(this.wrapS(sA + d), scratch)
        // 1 at the kerb end, 0 at the open end.
        const k = taperAt > 0 ? 1 - t : t
        const wr = width * (k * k * (3 - 2 * k)) * 0.98 + 0.02
        for (const p of [
          { lat: -0.02, h: 0.006 },
          { lat: wr * 0.5, h: 0.01 },
          { lat: wr, h: 0.004 },
        ]) {
          const lat = side * (sm.width + p.lat)
          tmp.copy(sm.position).addScaledVector(sm.right, lat)
          tmp.y += this._crossSlope(sm, lat) + p.h
          astro.pos.push(tmp.x, tmp.y, tmp.z)
          astro.uv.push((sA + d) / 3, (0.02 + p.lat) / 3)
          astro.col.push(1, 1, 1)
        }
      }
      for (let r = 0; r < steps; r++) {
        for (let c = 0; c < 2; c++) {
          const i0 = astro.base + r * 3 + c
          const i1 = i0 + 1,
            i2 = i0 + 3,
            i3 = i2 + 1
          if (side > 0) astro.idx.push(i0, i1, i2, i1, i3, i2)
          else astro.idx.push(i0, i2, i1, i1, i2, i3)
        }
      }
      astro.base += (steps + 1) * 3
    }

    // SERRATIONS ARE GEOMETRY, NOT A NORMAL MAP.
    //
    // A normal map cannot self-shadow and cannot break a silhouette, so a
    // normal-mapped serration on a 5 cm kerb disappears the moment the sun is
    // anywhere but side-on: the kerb goes back to reading as a flat painted
    // ribbon, which is exactly what the review saw. A real FIA kerb is a line of
    // precast units whose top face is cut into transverse ribs at a ~125 mm
    // pitch with ~16 mm of relief, with a recessed expansion joint every unit.
    // Both are now rows in the extruded ribbon, so every rib throws a real
    // shadow, breaks the outer edge line, and stays hard at every mip level.
    //
    // EVERY LONGITUDINAL STRIP IS ITS OWN PAIR OF ROWS. This is the whole trick,
    // and getting it wrong is why the first cut of this still looked flat:
    // `computeVertexNormals` averages the faces meeting at a vertex, and on a
    // triangle wave the up-slope and down-slope either side of a crest average to
    // *straight up*. Share the rows and every normal on the kerb comes back
    // vertical — perfect geometry, perfectly flat shading. Duplicating the rows
    // costs vertices but no extra triangles, and it is the only way the facets
    // shade as facets.
    //
    // THE RIB IS AN ASYMMETRIC SAWTOOTH, NOT A SYMMETRIC ONE. A symmetric
    // triangle wave presents two facets tilted the same amount either side of
    // vertical, so under a high sun both shade almost identically and the kerb
    // greys out into a smooth hump — which is what round 4's 17 mm groove on a
    // 180 mm pitch did. The casting has a steep leading flank and a long shallow
    // run-out: 26 mm of relief dropped over 42 mm (32 deg) and recovered over
    // 108 mm (14 deg) puts 46 deg between the two facet normals, so one is
    // always markedly darker than the other, and once the sun is below ~35 deg
    // along the kerb the steep flank shadows the trough outright.
    //
    // COST. ~16 rows/m x 7 columns over ~1.8 km of kerb is ~410 k vertices and
    // ~350 k triangles in ONE merged, static mesh.
    const RIB = 0.15 // serration pitch, metres (FIA casting)
    const RIBS_PER_UNIT = 6
    const UNIT = RIB * RIBS_PER_UNIT // 0.90 m precast unit
    const JOINT = 0.026 // expansion joint between two units
    const PITCH = UNIT + JOINT
    const GROOVE = 0.026 // serration depth, metres
    const RIB_STEEP = 0.28 // fraction of the pitch the steep flank uses
    const JOINT_DROP = 0.028 // expansion-joint recess, metres
    const TAPER = 4.0 // metres over which a run grows/dies
    // How much of the groove each profile column sees. The inner lip (under the
    // road) and the outer haunch (under the run-off) must stay put or the kerb
    // opens a sliver against its neighbours. Everything from the climb to the
    // FOOT of the vertical face is cut, so the serrations notch the outer edge
    // as well as the top — that notched edge is what breaks the silhouette and
    // stops the kerb reading as an extruded ribbon from a broadcast lens.
    const TOP = [0, 0.28, 0.92, 1, 1, 0.8, 0]
    // Albedo of PAINTED CONCRETE IN SUNLIGHT, not of paper. At the old values
    // (0.89 white over a 0.90 texture base) every kerb pixel in `chase` measured
    // 249-251 in the red channel — clipped, so all the relief shading was thrown
    // away before it reached the tonemap and the kerb read as flat plastic.
    const RED: readonly [number, number, number] = [0.44, 0.074, 0.072]
    const WHITE: readonly [number, number, number] = [0.7, 0.688, 0.665]
    const MORTAR: readonly [number, number, number] = [0.26, 0.254, 0.25]
    // What lives in the bottom of a trough: tyre-rubber dust, brake dust and the
    // grit that blows off the run-off. Nearly neutral, VERY dark, and it is the
    // only thing keeping the ribs countable at 40 m once their shading has gone
    // sub-pixel.
    const GRIME: readonly [number, number, number] = [0.052, 0.048, 0.044]
    // Laid rubber where the cars actually put a wheel on. Rubber on white paint
    // goes brown-grey; on red it goes near-black maroon.
    const RUBBER: readonly [number, number, number] = [0.075, 0.062, 0.06]

    /**
     * Lay a kerb as discrete precast units from sA to sB on `side`.
     * Rows land on rib crests, rib troughs and joint recesses, so every colour
     * change, every serration and every joint is a hard geometric edge.
     */
    const kerbRun = (
      sA: number,
      sB: number,
      side: number,
      wantW: number,
      wantH: number,
    ): void => {
      const spanM =
        (this.wrapS(sB) - this.wrapS(sA) + this.length) % this.length
      // A reversed pair of arc positions wraps into a span of nearly a whole
      // lap, which lays the kerb over itself three times over and turns every
      // hard paint edge into z-fighting mush. Nothing on this circuit wants more
      // than ~70 m of kerb in one run.
      if (spanM < PITCH * 3 || spanM > 120) return
      const units = Math.max(3, Math.round(spanM / PITCH))
      const total = units * PITCH
      const rubPhase = rng() * Math.PI * 2

      // (distance along the run, height multiplier, groove depth, colour) per row.
      const rows: KerbRow[] = []
      for (let k = 0; k < units; k++) {
        const d0 = k * PITCH
        const col = (k & 1) === 0 ? RED : WHITE
        // Settle: a real kerb line is laid by hand and no two units are flush.
        const settle = 1 + (rng() - 0.5) * 0.1
        // Weathering: the paint on a unit is sun-bleached and scrubbed by a
        // different amount from its neighbours'. Without this the alternation is
        // a perfect square wave and the kerb reads as printed.
        const bleach = 0.86 + rng() * 0.2
        for (let j = 0; j < RIBS_PER_UNIT; j++) {
          // Crest, then the trough at 28 % of the pitch — the steep flank. The
          // shallow run-out back up to the next crest is the remaining 72 %.
          // Grooves collect rubber dust and grit, so they are darker than the
          // crest even in flat light: that is the hard line that keeps the ribs
          // countable at 40 m where the shading has gone sub-pixel.
          rows.push({
            d: d0 + j * RIB,
            drop: 0,
            m: settle,
            col,
            shade: bleach,
            dirt: 0.06,
          })
          rows.push({
            d: d0 + (j + RIB_STEEP) * RIB,
            drop: GROOVE,
            m: settle,
            col,
            shade: bleach * 0.82,
            dirt: 0.62,
          })
        }
        rows.push({
          d: d0 + UNIT,
          drop: 0,
          m: settle,
          col,
          shade: bleach,
          dirt: 0.06,
        })
        rows.push({
          d: d0 + UNIT + 0.005,
          drop: JOINT_DROP,
          m: settle,
          col: MORTAR,
          shade: 0.9,
          dirt: 0.55,
        })
        rows.push({
          d: d0 + PITCH - 0.005,
          drop: JOINT_DROP,
          m: settle,
          col: MORTAR,
          shade: 0.9,
          dirt: 0.55,
        })
      }
      rows.push({
        d: total,
        drop: 0,
        m: 1,
        col: (units & 1) === 0 ? RED : WHITE,
        shade: 1,
        dirt: 0.06,
      })

      const pc = 7
      const emitRow = (row: KerbRow): void => {
        const sm = this.sampleAt(this.wrapS(sA + row.d), scratch)
        const taper =
          smoothstep(0, TAPER, row.d) * smoothstep(0, TAPER, total - row.d)
        // Never let the kerb reach past the paved envelope: everything outboard
        // of hw + VERGE belongs to environment.js and is usually green.
        const room = hw + VERGE - 0.14 - sm.width
        const w = clamp(wantW, 0.5, Math.max(0.5, room)) * lerp(0.42, 1, taper)
        const h = wantH * row.m * taper
        const profile = kerbProfile(w, h)
        // LAID RUBBER AT THE APEX. The minimum-curvature line is computed as
        // signed lateral metres, so "how close does the racing line come to this
        // kerb" is exact — no authored per-corner numbers, and it lands on the
        // apex of every corner on any layout. Where the line runs to the track
        // limit the whole top face is black with rubber; a metre or two out it
        // is clean paint.
        // PATCHY ALONG THE RUN. Tyres do not lay rubber evenly, and the
        // straight-line 0.76 this term returns over the whole apex-and-exit
        // window greys the entire kerb to one dull tone — which throws away the
        // red/white that makes a kerb readable at any distance at all. Roughly
        // 7 m of blackened kerb alternating with 7 m of dirty-but-legible paint
        // is what a photograph of a used apex shows.
        const patchy =
          0.4 + 0.6 * (0.5 - 0.5 * Math.cos(row.d * 0.9 + rubPhase))
        const rubber =
          smoothstep(3.0, 0.3, Math.abs(side * sm.width - sm.racing)) * patchy
        for (let c = 0; c < pc; c++) {
          const p = profile[c]
          const lat = side * (sm.width + p.lat)
          const al = Math.abs(lat)
          // A groove may never cut a column below a quarter of its own height,
          // or the notch on the vertical face would punch through the run-off.
          const gd =
            p.skirt !== undefined
              ? 0
              : Math.min(row.drop * TOP[c] * taper, Math.max(0, p.h) * 0.7)
          tmp.copy(sm.position).addScaledVector(sm.right, lat)
          tmp.y +=
            this._crossSlope(sm, lat) +
            (p.skirt !== undefined ? p.skirt - droopAt(al) : p.h - gd)
          painted.pos.push(tmp.x, tmp.y, tmp.z)
          painted.uv.push((sA + row.d) / KERB_TILE, p.v)
          const t = p.tint * row.shade
          // Dirt lives in the troughs and the joints; rubber sits on the top
          // face and the leading chamfer only — the vertical face and the
          // haunch never see a tyre.
          const onTop = c >= 1 && c <= 4 ? 1 : 0.25
          const grime = clamp(row.dirt + rubber * 0.3 * onTop, 0, 0.92)
          const rub = rubber * 0.55 * onTop
          for (let ch = 0; ch < 3; ch++) {
            const paint = row.col[ch] * t
            painted.col.push(
              lerp(lerp(paint, GRIME[ch], grime), RUBBER[ch], rub),
            )
          }
        }
      }
      for (let r = 0; r < rows.length - 1; r++) {
        emitRow(rows[r])
        emitRow(rows[r + 1])
        const b0 = painted.base + r * 2 * pc
        for (let c = 0; c < pc - 1; c++) {
          const i0 = b0 + c,
            i1 = i0 + 1,
            i2 = i0 + pc,
            i3 = i2 + 1
          if (side > 0) painted.idx.push(i0, i1, i2, i1, i3, i2)
          else painted.idx.push(i0, i2, i1, i1, i2, i3)
        }
      }
      painted.base += (rows.length - 1) * 2 * pc
    }

    // NEGATIVE KERB. The drainage gutter a fast corner gets instead of a ramp,
    // and it is a CASTING with two near-vertical walls, not a dish: the inner
    // wall drops 105 mm over 60 mm so the shadow it throws across the gutter
    // floor is the thing that tells you there is a hole in the road at all. The
    // old profile fell away over 220 mm at 25 deg and photographed as a grey
    // smear painted just outboard of the white line.
    const negProfile: RibbonProfilePoint[] = [
      { lat: -0.02, h: 0.004, v: 0.0 }, // flush with the asphalt
      { lat: 0.1, h: -0.012, v: 0.05 }, // the arris the tyre drops over
      { lat: 0.16, h: -0.108, v: 0.13 }, // near-vertical inner wall
      { lat: 0.62, h: -0.124, v: 0.4 }, // gutter floor, falling outboard
      { lat: 1.14, h: -0.118, v: 0.66 },
      { lat: 1.22, h: -0.024, v: 0.76 }, // near-vertical outer wall
      { lat: 1.4, h: 0.028, v: 0.88 }, // raised outer nose
      { lat: 1.72, h: -0.034, v: 1.0 }, // back down onto the run-off
    ]

    /**
     * One sausage hump: a 4.2 m ramped block outboard of the exit kerb.
     *
     * Six columns, not four, and 33 rows, not 11. A sausage is a 150 mm-tall
     * extrusion with a flat crown, a chamfer each side and a near-vertical
     * outboard face, and it carries the same transverse ribbing as a kerb — at
     * 11 rows a 4.2 m hump had one vertex every 420 mm, which is coarser than
     * the rib pitch, so there was nothing on it but a smooth yellow loaf.
     */
    const humpRun = (
      sA: number,
      len: number,
      side: number,
      latIn: number,
      height: number,
    ): void => {
      const ROWS = 33
      const RIB_M = 0.21 // sausage rib pitch, metres
      const prof = [
        { lat: latIn, dh: 0.03, v: 0.0 },
        { lat: latIn + 0.11, dh: 0.58, v: 0.12 },
        { lat: latIn + 0.3, dh: 1.0, v: 0.32 },
        { lat: latIn + 0.8, dh: 1.0, v: 0.66 },
        { lat: latIn + 1.0, dh: 0.6, v: 0.86 },
        { lat: latIn + 1.06, dh: 0.05, v: 1.0 },
      ]
      const pc = prof.length
      for (let r = 0; r < ROWS; r++) {
        const t = r / (ROWS - 1)
        const sm = this.sampleAt(this.wrapS(sA + len * t), scratch)
        const rise = smoothstep(0, 0.16, t) * smoothstep(1, 0.84, t)
        // Transverse ribs, cut into the crown only (the chamfers keep their
        // line so the silhouette stays a clean loaf end-on).
        const rib = 0.5 - 0.5 * Math.cos(((len * t) / RIB_M) * Math.PI * 2)
        for (const p of prof) {
          const lat = side * (sm.width + p.lat)
          const cut = 0.014 * rib * Math.min(1, p.dh * 1.6) * rise
          tmp.copy(sm.position).addScaledVector(sm.right, lat)
          tmp.y +=
            this._crossSlope(sm, lat) + 0.004 + height * p.dh * rise - cut
          sausage.pos.push(tmp.x, tmp.y, tmp.z)
          sausage.uv.push((sA + len * t) / 2.6, p.v)
          const sh = lerp(1, 0.66, rib * Math.min(1, p.dh * 1.6))
          sausage.col.push(sh, sh, sh)
        }
      }
      for (let r = 0; r < ROWS - 1; r++) {
        for (let c = 0; c < pc - 1; c++) {
          const i0 = sausage.base + r * pc + c
          const i1 = i0 + 1,
            i2 = i0 + pc,
            i3 = i2 + 1
          if (side > 0) sausage.idx.push(i0, i1, i2, i1, i3, i2)
          else sausage.idx.push(i0, i2, i1, i1, i2, i3)
        }
      }
      sausage.base += ROWS * pc
    }

    for (const corner of this.corners) {
      if (corner.kerb === 'none') continue
      const inside = corner.side // +1 right-hander
      const slow = corner.radius < 90
      const chicane = corner.radius < 55 // hairpins and chicanes
      // A fast curve is taken flat and nobody puts a wheel on the inside of it:
      // a white line is the whole story there.
      if (corner.radius >= 300 && !corner.negative) continue
      // 190 m-plus: apex kerb only, no exit kerb. This is what breaks the
      // unbroken candy stripe — the review measured a red/white ribbon running
      // 300 m down BOTH sides of the `wide` frame, because a 218 m fillet was
      // getting a 115 m apex kerb inboard and a 70 m exit kerb outboard, which
      // then joined onto the next corner's.
      const fast = corner.radius >= 190
      const kw = slow ? 1.18 : 0.98
      const kh = slow ? 0.068 : 0.052

      // Apex kerb, a window centred on the apex. Real apex kerbs are 40-60 m
      // however long the corner is; this used to run to 115 m.
      const toIn = Math.min(this.wrapS(corner.sApex - corner.sIn), 200)
      const toOut = Math.min(this.wrapS(corner.sOut - corner.sApex), 200)
      const inA = this.wrapS(corner.sApex - Math.min(toIn + 4, 34))
      const inB = this.wrapS(corner.sApex + Math.min(toOut + 8, 40))
      if (corner.negative) {
        // Gutter through the corner, a short run of raised kerb either side of
        // it. Do NOT express these as (apexWindow -> gutterStart): on a long
        // fillet the apex window opens well after turn-in and the pair reverses.
        const gA = this.wrapS(corner.sIn - 10),
          gB = this.wrapS(corner.sOut + 16)
        ribbon(negative, gA, gB, inside, negProfile, 3, null)
        kerbRun(this.wrapS(gA - 24), gA, inside, kw, kh)
        kerbRun(gB, this.wrapS(gB + 24), inside, kw, kh)
      } else {
        kerbRun(inA, inB, inside, kw, kh)
        // Astroturf where the kerb stops, inboard side.
        astroRun(this.wrapS(inA - 9), inA, inside, kw * 0.85, +1)
        astroRun(inB, this.wrapS(inB + 9), inside, kw * 0.85, -1)
      }

      // Exit kerb on the outside — where the car is actually unloaded. A fast
      // corner gets a token one; a slow one gets the full 40 m.
      {
        const exitLen = fast ? 22 : clamp(corner.length * 0.22 + 14, 14, 42)
        const exA = this.wrapS(corner.sApex + 6)
        const exB = this.wrapS(corner.sApex + 6 + exitLen)
        kerbRun(exA, exB, -inside, kw * 0.92, kh * 0.85)
        astroRun(exB, this.wrapS(exB + 9), -inside, kw * 0.78, -1)
      }

      // Entry kerb on the outside of a chicane or a hairpin, which is the only
      // place a driver actually clips the outside kerb turning in.
      if (chicane) {
        kerbRun(
          this.wrapS(corner.sIn - 20),
          this.wrapS(corner.sIn + 4),
          -inside,
          0.92,
          0.05,
        )
      }

      // Sausage kerbs: discrete humps just beyond the exit kerb.
      //
      // These have to be built off INTERPOLATED samples. A hump is 4.2 m long
      // and the sample step is 2 m, so routing them through `ribbon` (which
      // steps whole samples and bails under five of them) emitted precisely
      // nothing — there has never been a sausage kerb on this circuit.
      if (corner.sausage) {
        const base = clamp(
          kw * 0.92,
          0.5,
          hw + VERGE - 1.4 - this.sampleAt(corner.sApex).width,
        )
        for (let hI = 0; hI < 4; hI++) {
          humpRun(
            this.wrapS(corner.sApex + 18 + hI * 6.4),
            4.2,
            -inside,
            base,
            0.155,
          )
        }
      }
    }

    const finish = (
      buf: RibbonBuffer,
      mat: THREE.Material,
      name: string,
      cast = true,
    ): THREE.Mesh | null => {
      if (!buf.idx.length) return null
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3))
      g.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uv, 2))
      g.setAttribute('color', new THREE.Float32BufferAttribute(buf.col, 3))
      g.setIndex(buf.idx)
      g.computeVertexNormals()
      g.computeBoundingSphere()
      const mesh = new THREE.Mesh(g, mat)
      mesh.name = name
      mesh.castShadow = cast
      mesh.receiveShadow = true
      mesh.matrixAutoUpdate = false
      return mesh
    }

    const kerbMat = assets.material('track/kerb', () => {
      const maps = assets.get('track/kerbMaps', () => {
        // NEUTRAL, not banded: the red/white is vertex colour on the unit
        // geometry, so it stays a hard edge at every distance and mip level.
        // `ribs: 0` — the serrations are real rows in the ribbon now, and a
        // normal-mapped rib at a different pitch on top of them beats against
        // the geometry into a moire.
        const m = cloneMaps(
          kerbStripe.create({
            size: 512,
            blocks: 6,
            ribs: 0,
            bands: false,
            ribCycles: 44,
            key: 'track/kerb-f1',
          }),
        )
        setRepeat(m, 1, 1)
        return m
      })
      const mat = new THREE.MeshStandardMaterial({
        ...mapsToMaterial(maps),
        vertexColors: true,
        roughness: 1,
        metalness: 0,
        envMapIntensity: 0.85,
        dithering: true,
        // The kerb's inner edge deliberately overlaps the road ribbon by 10 cm.
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      })
      // The bake is now physically scaled (see kerbStripe), so this is 1:1.
      mat.normalScale.set(1, 1)
      return mat
    })

    const astroMat = assets.material('track/astroturf', () => {
      const maps = assets.get('track/astroMaps', () => {
        const m = cloneMaps(
          grass.create({ size: 512, dry: 0.02, key: 'track/astro' }),
        )
        setRepeat(m, 1, 1)
        return m
      })
      // Real kerb astroturf is a DULL, blue-shifted synthetic green — nothing
      // like mown grass, and a long way off the 0x4e7a3a it used to be, which
      // photographed as a flat emerald rectangle painted on the tarmac.
      const mat = new THREE.MeshStandardMaterial({
        ...mapsToMaterial(maps),
        vertexColors: true,
        color: 0x3c5a34,
        roughness: 1,
        metalness: 0,
        envMapIntensity: 0.4,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      })
      mat.normalScale.set(1.1, 1.1)
      return mat
    })

    const sausageMat = assets.material('track/sausage', () => {
      const maps = assets.get('track/sausageMaps', () => {
        const m = cloneMaps(
          kerbStripe.create({
            size: 256,
            blocks: 3,
            ribs: 0,
            a: [0.78, 0.55, 0.04],
            c: [0.1, 0.1, 0.1],
            key: 'track/kerb-sausage',
          }),
        )
        setRepeat(m, 1, 1)
        return m
      })
      const mat = new THREE.MeshStandardMaterial({
        ...mapsToMaterial(maps),
        vertexColors: true,
        roughness: 1,
        metalness: 0,
        envMapIntensity: 0.7,
      })
      mat.normalScale.set(0.4, 0.4)
      return mat
    })

    const negMat = assets.material('track/negativekerb', () => {
      const maps = assets.get('track/negMaps', () => {
        const m = cloneMaps(
          concrete.create({ size: 512, stain: 0.6, key: 'track/neg-concrete' }),
        )
        setRepeat(m, 1, 1)
        return m
      })
      const mat = new THREE.MeshStandardMaterial({
        ...mapsToMaterial(maps),
        vertexColors: true,
        color: 0x9d9c98,
        roughness: 1,
        metalness: 0,
        envMapIntensity: 0.6,
      })
      mat.normalScale.set(0.7, 0.7)
      return mat
    })

    // SHADOW BUDGET. Round 4 turned the painted kerb's shadow off on the
    // argument that a 5 cm step throws a 5 cm shadow nobody can see. That is
    // true of the kerb's own footprint and completely wrong about the thing that
    // actually matters: a shadow caster SELF-shadows, and a 26 mm serration on a
    // 150 mm pitch throws a hard black bar into every trough whenever the sun is
    // below ~35 deg to the kerb's axis, which is most of a lap. Without it the
    // ribs are lit purely by their facet normals under an open sky, the two
    // flanks come out four values apart, and the whole run flattens into the
    // painted ribbon three consecutive reviews called it. It is one extra static
    // draw into a cascade that already gates by chunk.
    for (const m of [
      finish(painted, kerbMat, 'KerbsPainted', true),
      finish(sausage, sausageMat, 'KerbsSausage', true),
      finish(negative, negMat, 'KerbsNegative', true),
      finish(astro, astroMat, 'KerbsAstroturf', false),
    ])
      if (m) group.add(m)

    return group
  },
}

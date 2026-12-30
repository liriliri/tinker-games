/** Run-off aprons, gravel traps and painted run-off markings. */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { gravel } from 'tinker-share/textures/terrain/gravel'
import runoffReliefGLSL from '../../shaders/runoffRelief.glsl?raw'
import shoulderJoinGLSL from '../../shaders/shoulderJoin.glsl?raw'
import { seamlessFbm } from 'tinker-share/lib/textures/noise'
import { mapsToMaterial } from 'tinker-share/lib/textures/surface'
import { chainCompile } from 'tinker-share/lib/shaders/chainCompile'
import { clamp, lerp, smoothstep } from 'tinker-share/lib/math'
import { type PaintBucket, _v } from '../environment/common'
import { appendGridIndices, ribbonGeometry, stripGeometry } from '../geometry'
import { tiledMaps, trackAsphaltMaps } from '../materials'
import { SPONSORS, trackPaintTexture } from '../environment/textures'
import type { Environment } from '../environment'
import {
  TURF_ALBEDO_TRIM,
  cornerRows,
  rowSample,
  turfMaps,
} from './terrainShared'

export const runOffPart = {
  _buildRunOff(this: Environment): THREE.Mesh {
    const c = this.circuit
    const n = c.samples.length
    const hw = c.halfWidth
    const COLS = c.detail === 'low' ? 5 : 9
    const pos = [],
      uv = [],
      col = [],
      blend = [],
      edge = [],
      surfaceEdges = [],
      idx: number[] = []
    let base = 0

    for (const side of [-1, 1]) {
      const rowList = cornerRows(this, side)
      for (const r of rowList) {
        const i0 = Math.floor(r) % n
        const i1 = (i0 + 1) % n
        const f = r - Math.floor(r)
        const sm = f === 0 ? c.samples[i0] : c.sampleAt(r * c.step, rowSample)
        const ix0 = this._ci(i0, side)
        const ix1 = this._ci(i1, side)
        const w = lerp(this.corr.runoff[ix0], this.corr.runoff[ix1], f)
        const gAmt = lerp(this.corr.gravel[ix0], this.corr.gravel[ix1], f)
        const pAmt = lerp(this.corr.paint[ix0], this.corr.paint[ix1], f)
        const ak = Math.abs(sm.curvature)
        const outside = Math.sign(sm.curvature) !== side && ak > 0.0016
        const cAstro = outside
          ? smoothstep(0.002, 0.006, ak)
          : 0.28 * smoothstep(0.0026, 0.0075, ak)
        const macro = seamlessFbm(
          (((sm.position.x * 0.006) % 1) + 1) % 1,
          (((sm.position.z * 0.006) % 1) + 1) % 1,
          { freq: 6, octaves: 3, seed: 401 },
        )
        for (let cix = 0; cix < COLS; cix++) {
          // Columns must run in increasing signed lateral for the ground-ribbon
          // winding rule (right x tangent = +up) to hold.
          const t = side < 0 ? 1 - cix / (COLS - 1) : cix / (COLS - 1)
          const tt = Math.pow(t, 1.35)
          const lat = side * (hw + 1.15 + tt * w)
          _v.copy(sm.position).addScaledVector(sm.right, lat)
          _v.y = this._edgeY(sm, lat)
          pos.push(_v.x, _v.y, _v.z)
          uv.push(lat / 4, (r * c.step) / 4)

          // Keep the broad gravel footprint separate from the surface edge.
          // The shader resolves the actual stone boundary in metres.
          const gravelHere = gAmt * smoothstep(0.22, 0.62, tt)
          const paintHere =
            Math.abs(pAmt) *
            (1 - smoothstep(3.4, 6.2, tt * w)) *
            (1 - gravelHere)
          const scuff =
            (1 - smoothstep(0.2, 1.3, tt * w)) * (0.55 + 0.45 * macro)
          blend.push(gAmt, paintHere, pAmt < 0 ? 1 : 0, scuff)
          /**
           * Astroturf: a 0.5-1 m synthetic green strip immediately outboard of
           * the kerb, owned by this ribbon because it covers the first metre out.
           */
          const edgeM = tt * w
          surfaceEdges.push(edgeM, w - edgeM)
          const astro =
            clamp(cAstro, 0, 1) *
            (1 - smoothstep(0.55, 1.05, edgeM)) *
            (0.72 + 0.28 * macro)
          edge.push(astro)

          const dust = clamp(1 - (tt * w) / 6, 0, 1)
          const shade = (0.74 + macro * 0.28) * lerp(1.0, 1.07, dust)
          col.push(shade * 1.02, shade, shade * 0.98)
        }
      }
      appendGridIndices(idx, rowList.length, COLS, base)
      base += rowList.length * COLS
    }

    const g = ribbonGeometry(pos, uv, col, idx)
    g.setAttribute('aBlend', new THREE.Float32BufferAttribute(blend, 4))
    g.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 1))
    g.setAttribute(
      'aSurfaceEdges',
      new THREE.Float32BufferAttribute(surfaceEdges, 2),
    )

    const preview = c.detail === 'low'
    const materialKey = 'env/runoff' + (preview ? '/preview' : '')
    const asphaltMaps = trackAsphaltMaps('runoff', preview)
    const gravelMaps = tiledMaps('env/gravelMaps', () => gravel.create({}))

    const mat = assets.material(materialKey, () => {
      const m = new THREE.MeshStandardMaterial({
        ...mapsToMaterial(asphaltMaps),
        vertexColors: true,
        roughness: 1,
        metalness: 0,
        envMapIntensity: 0.45,
        polygonOffset: true,
        polygonOffsetFactor: 2,
        polygonOffsetUnits: 2,
        dithering: true,
      })
      const K = (4 / 1.5).toFixed(4) // asphalt worldSize / gravel worldSize
      m.onBeforeCompile = (shader) => {
        shader.uniforms.uGravelMap = { value: gravelMaps.map }
        shader.uniforms.uGravelNrm = { value: gravelMaps.normalMap }
        shader.uniforms.uRunoffTurfMap = { value: turfMaps().map }
        shader.uniforms.uRunoffTurfTrim = {
          value: new THREE.Color(TURF_ALBEDO_TRIM),
        }
        // Run-off paint: dust, tyre rubber and two winters of UV, so the green is
        // muted rather than a bright display colour.
        shader.uniforms.uPaintA = { value: new THREE.Color(0x4a6b40) }
        shader.uniforms.uPaintB = { value: new THREE.Color(0x2f5580) }
        shader.uniforms.uAstro = { value: new THREE.Color(0x3f5c37) }
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            '#include <common>\nattribute vec4 aBlend;\nattribute float aEdge;\nattribute vec2 aSurfaceEdges;\nvarying vec4 vBlend;\nvarying float vEdge;\nvarying vec2 vSurfaceEdges;',
          )
          .replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\n\tvBlend = aBlend;\n\tvEdge = aEdge;\n\tvSurfaceEdges = aSurfaceEdges;',
          )
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
uniform sampler2D uGravelMap;
uniform sampler2D uGravelNrm;
uniform sampler2D uRunoffTurfMap;
uniform vec3 uRunoffTurfTrim;
uniform vec3 uPaintA;
uniform vec3 uPaintB;
uniform vec3 uAstro;
varying vec4 vBlend;
varying float vEdge;
varying vec2 vSurfaceEdges;
${shoulderJoinGLSL}`,
          )
          .replace('void main() {', `${runoffReliefGLSL}\nvoid main() {`)
          .replace(
            '#include <map_fragment>',
            `// The road overlaps the first 0.45 m. Ease into the brighter, flatter apron beyond it.
float shoulderFade = smoothstep(0.45, 0.82, vSurfaceEdges.x);
float sandCover = 0.0;
float runoffTurf = 0.0;
vec2 gravelUv = vMapUv * ${K};
vec2 runoffTurfUv = vMapUv * (4.0 / 3.0);

vec2 pavedUv = vMapUv;
float chipShadow = 0.0;
float compaction = 0.0;
float runoffFringe = 0.0;
vec3 runoffFringeColor = vec3(0.0);
{
  float runoffWidth = vSurfaceEdges.x + vSurfaceEdges.y;
  float boundary = runoffWidth * (0.43 + (1.0 - vBlend.x) * 1.28);
  // Let sand drift between the exposed chips along an uneven edge.
  vec2 metres = vMapUv * 4.0;
  vec2 field = mat2(0.8, 0.6, -0.6, 0.8) * metres;
  float bed = texture2D(uGravelMap, field * 0.013).a;
  float pockets = texture2D(uGravelMap, metres * 0.083 + bed * 0.014).a;
  vec4 gravelSurface = texture2D(uGravelMap, gravelUv);
  float drift = shoulderVariation(metres.y * 0.15) - 0.5;
  // Vary the bank over metres, then let sand fill the gaps between
  // individual stones. Limit the drift on narrow shoulders.
  float bank = drift * 0.85 + (bed - 0.6) * 0.56 + (pockets - 0.6) * 0.46;
  float edge = vSurfaceEdges.x - boundary + bank * smoothstep(1.0, 5.0, runoffWidth);
  float spread = min(runoffWidth * 0.28, mix(0.42, 1.05, bed));
  float deposit = smoothstep(-spread, spread + 0.001, edge);
  deposit *= shoulderFade * smoothstep(0.18, 0.45, vBlend.x);
  vec2 dx = dFdx(vMapUv), dy = dFdy(vMapUv);
  sandCover = deposit;
  if (deposit > 0.0 && deposit < 1.0) {
    float depth = stoneDepth(vMapUv, dx, dy);
    float fill = deposit + 4.0 * deposit * (1.0 - deposit)
               * (0.62 * (depth - 0.5) + 0.44 * (gravelSurface.a - 0.58));
    sandCover = smoothstep(0.08, 0.92, fill);
  }
  mat3 frame = getTangentFrame(-vViewPosition, normalize(vNormal), vMapUv);
  vec3 eye = transpose(frame) * normalize(vViewPosition);
  float nearField = (1.0 - smoothstep(4.0, 15.0, length(vViewPosition)))
                  * shoulderFade * smoothstep(0.0, 0.15, vSurfaceEdges.y);
  // Only the exposed chips cast micro-shadows. Fade their depth into the sand.
  float relief = nearField * (1.0 - sandCover);
  pavedUv += stoneOffset(pavedUv, eye, relief, dx, dy);
  #if NUM_DIR_LIGHTS > 0
    if (relief > 0.01) {
      vec3 sun = transpose(frame) * directionalLights[0].direction;
      chipShadow = relief * stoneShadow(pavedUv, sun, dx, dy);
    }
  #endif
  diffuseColor.rgb *= textureGrad(map, pavedUv, dx, dy).rgb;
  float dust = smoothstep(0.44, 0.82, 0.55 * bed + 0.45 * pockets);
  // Broken tyre scuffs wander along the shoulder and fade at both joins.
  vec2 tracks = vec2(vSurfaceEdges.x + drift * 0.52 + pockets * 0.05, metres.y);
  float rut = texture2D(uGravelMap, tracks * vec2(0.19, 0.009)).a;
  float wear = shoulderFade * smoothstep(0.0, 0.25, vSurfaceEdges.y);
  compaction = wear * smoothstep(0.55, 0.86, rut) * smoothstep(0.30, 0.72, bed);
  float pv = vBlend.y * ( 1.0 - smoothstep( 0.0, 0.3, sandCover ) ) * 0.88;
  vec3 paint = mix( uPaintA, uPaintB, vBlend.z );
  float luma = dot( diffuseColor.rgb, vec3( 0.333 ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, paint * ( 0.62 + 1.9 * luma ), pv );
  // A finer scale keeps individual grains below the size of the apron stones.
  float sand = texture2D(uGravelMap, gravelUv * 4.0).a;
  float grains = 1.0 + (sand - 0.6) * 0.32 + (gravelSurface.a - 0.58) * 0.28;
  vec3 sandColor = vec3(0.115, 0.111, 0.102) * grains;
  diffuseColor.rgb = mix(diffuseColor.rgb, sandColor, sandCover);
  // Fine chips collect in pockets. Use the displaced UVs so the two
  // grain sizes stay together as the camera moves.
  vec3 fineChips = textureGrad(map, pavedUv * 2.35, dFdx(vMapUv) * 2.35, dFdy(vMapUv) * 2.35).rgb;
  float fineCover = wear * (1.0 - pv) * smoothstep(0.50, 0.84, pockets);
  diffuseColor.rgb = mix(diffuseColor.rgb, fineChips, 0.32 * fineCover * (1.0 - sandCover));
  vec3 tint = mix(vec3(0.89, 0.91, 0.94), vec3(1.09, 1.07, 1.04), dust);
  float grain = 1.0 + (pockets - 0.6) * 0.20;
  diffuseColor.rgb *= mix(vec3(1.0), tint * grain, wear * (1.0 - pv));
  diffuseColor.rgb *= 1.0 - mix(0.24, 0.14, sandCover) * compaction;
  diffuseColor.rgb = mix( diffuseColor.rgb,
    diffuseColor.rgb * vec3( 0.90, 0.82, 0.70 ) + vec3( 0.030, 0.024, 0.014 ),
    vBlend.w * 0.22 * smoothstep(0.45, 0.92, vSurfaceEdges.x) );
  {
    float av = clamp( vEdge, 0.0, 1.0 ) * ( 1.0 - sandCover );
    float pile = 0.70 + 0.60 * texture2D( uGravelMap, vMapUv * vec2( 8.0, 1.4 ) ).g;
    float luma = dot( diffuseColor.rgb, vec3( 0.333 ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, uAstro * pile * ( 0.55 + 1.5 * luma ), av * 0.90 );
  }
  runoffFringe = fringeAmountAt(vSurfaceEdges.y);
  if (runoffFringe > 0.001) {
    vec3 grass = texture2D(uRunoffTurfMap, runoffTurfUv).rgb * uRunoffTurfTrim;
    vec4 edge = grassFringe(vMapUv * 4.0, -vSurfaceEdges.y, gravelSurface, grass);
    runoffTurf = edge.a * runoffFringe;
    runoffFringeColor = edge.rgb;
  }
}`,
          )
          .replace(
            '#include <normal_fragment_maps>',
            THREE.ShaderChunk.normal_fragment_maps.replace(
              'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;',
              `vec2 dx = dFdx(vMapUv), dy = dFdy(vMapUv);
               vec3 mapN = mix( textureGrad(normalMap, pavedUv, dx, dy).xyz,
                                texture2D(uGravelNrm, gravelUv * 4.0).xyz, sandCover ) * 2.0 - 1.0;
               // Preserve the road join and soften relief under the turf.
               float reliefScale = mix(1.55, 0.24, sandCover) * (1.0 - 0.38 * compaction);
               mapN.xy *= mix(1.0, reliefScale, shoulderFade) * (1.0 - runoffTurf * 0.7);`,
            ),
          )
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
            diffuseColor.rgb *= mix(0.94, 1.0, shoulderFade);
            diffuseColor.rgb = mix(diffuseColor.rgb, runoffFringeColor, runoffFringe);`,
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
            roughnessFactor = mix(roughnessFactor, 1.0, 0.85);
            roughnessFactor = mix(roughnessFactor, 0.985, sandCover);
            roughnessFactor = mix(roughnessFactor, 0.98, runoffFringe);`,
          )
          .replace(
            '#include <aomap_fragment>',
            THREE.ShaderChunk.aomap_fragment.replace(
              'texture2D( aoMap, vAoMapUv ).r',
              'mix(textureGrad(aoMap, pavedUv, dFdx(vMapUv), dFdy(vMapUv)).r, 0.81, sandCover)',
            ),
          )
          .replace(
            '#include <lights_fragment_end>',
            `#include <lights_fragment_end>
            reflectedLight.directDiffuse *= 1.0 - 0.78 * chipShadow;
            reflectedLight.indirectDiffuse *= 1.0 - 0.32 * chipShadow;
            reflectedLight.directSpecular *= 0.12;
            reflectedLight.indirectSpecular *= 0.16;`,
          )
      }
      m.customProgramCacheKey = () => 'env-runoff'
      return m
    })

    const mesh = new THREE.Mesh(g, mat)
    mat.userData.wetGround = 'runoff'
    mesh.name = 'RunOff'
    mesh.receiveShadow = true
    return mesh
  },
  /**
   * Mown grass verge from the run-off edge out past the barrier; shares `_edgeY`
   * with its neighbours and lands 2 cm proud of the terrain grid.
   */

  _buildRunOffPaint(this: Environment): THREE.Group {
    const c = this.circuit
    const n = c.samples.length
    const group = new THREE.Group()
    group.name = 'RunOffPaint'
    const hw = c.halfWidth
    const rng = this.rngFor('runoff-paint')
    const rows = 10
    const length = 26
    const inner = hw + 4.5
    const outer = inner + 6.5
    const requiredRunoff = outer - (hw + 1.15)
    const halfSpan = Math.ceil(length / (2 * c.step))

    const spots: { i: number; side: number }[] = []
    for (let i = 0; i < n; i += 3) {
      const k = Math.abs(c.samples[i].curvature)
      const ahead = Math.abs(c.samples[(i + 30) % n].curvature)
      if (k < 0.0032 || ahead > k * 0.75) continue
      const side = c.samples[i].curvature > 0 ? 1 : -1
      // Validate the full wordmark footprint, including the material transition.
      let paved = true
      for (let sample = i - halfSpan; sample <= i + halfSpan; sample++) {
        const ix = this._ci((sample + n) % n, side)
        if (
          this.corr.skip[ix] ||
          this.corr.runoff[ix] < requiredRunoff ||
          this.corr.gravel[ix] > 0.1
        ) {
          paved = false
          break
        }
      }
      if (!paved) continue
      if (spots.length && Math.abs(i - spots[spots.length - 1].i) < 45) continue
      spots.push({ i, side })
    }

    const byTex = new Map<string, PaintBucket>()
    for (const spot of spots) {
      const sp = SPONSORS[Math.floor(rng() * SPONSORS.length)]
      const key = `env/paint-${sp.n}`
      let bucket = byTex.get(key)
      if (!bucket)
        byTex.set(key, (bucket = { sp, pos: [], uv: [], idx: [], base: 0 }))

      const step = length / (rows - 1)
      const b0 = bucket.base
      for (let r = 0; r < rows; r++) {
        const s = c.wrapS(spot.i * c.step - length * 0.5 + r * step)
        const sm = c.sampleAt(s)
        const t = r / (rows - 1)
        for (let k = 0; k < 2; k++) {
          const lat = spot.side * (k ? outer : inner)
          _v.copy(sm.position).addScaledVector(sm.right, lat)
          _v.y = this._edgeY(sm, lat) + 0.012
          bucket.pos.push(_v.x, _v.y, _v.z)
          // u must flip on the left-hand apron or the lettering is mirrored.
          bucket.uv.push(spot.side > 0 ? t : 1 - t, k ? 0 : 1)
        }
      }
      appendGridIndices(bucket.idx, rows, 2, b0, spot.side < 0)
      bucket.base += rows * 2
    }

    for (const [key, b] of byTex) {
      if (!b.idx.length) continue
      const g = stripGeometry(b.pos, b.uv, b.idx)
      const mat = assets.material(
        `${key}-mat`,
        () =>
          new THREE.MeshStandardMaterial({
            map: trackPaintTexture(key, b.sp),
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            roughness: 0.72,
            metalness: 0,
            envMapIntensity: 0.4,
            opacity: 0.86,
            polygonOffset: true,
            polygonOffsetFactor: -4,
            polygonOffsetUnits: -4,
          }),
      )
      const mesh = new THREE.Mesh(g, mat)
      mesh.renderOrder = 1
      group.add(mesh)
    }
    return group
  },
}

import {
  Data3DTexture,
  LinearFilter,
  MathUtils,
  RGFormat,
  RepeatWrapping,
  type Texture,
} from 'three'
import type { Node } from 'three/webgpu'
import {
  Fn,
  If,
  clamp,
  dot,
  float,
  max,
  mix,
  smoothstep,
  texture3D,
  vec2,
  vec3,
} from 'three/tsl'
import { textureUniform } from '../../lib/shaders/textureUniform.tsl'

const emptyVolume = new Data3DTexture(new Uint8Array([0, 0]), 1, 1, 1)
emptyVolume.format = RGFormat
emptyVolume.wrapS = emptyVolume.wrapT = emptyVolume.wrapR = RepeatWrapping
emptyVolume.minFilter = emptyVolume.magFilter = LinearFilter
emptyVolume.needsUpdate = true

/** Sample a mutable 3D texture binding at shader-defined coordinates (lod 0). */
export function texture3DUniform(source: { value: Data3DTexture | null }) {
  const binding = MathUtils.generateUUID()
  const current = () => source.value ?? emptyVolume
  return (uvw: Node<'vec3'>) => {
    const sample = texture3D(current(), uvw, float(0.0))
    Object.defineProperty(sample, 'value', { get: current })
    sample.getUniformHash = () => binding
    return sample
  }
}

export function makeCloudField(
  weatherHolder: { value: Texture | null },
  noiseHolder: { value: Data3DTexture | null },
  fineDetail: boolean,
) {
  const sampleWeatherTex = textureUniform(weatherHolder, true)
  const sampleNoiseTex = texture3DUniform(noiseHolder)

  const sampleCloudWeather = (uv: Node<'vec2'>) =>
    sampleWeatherTex(uv, 0).rgb

  const sampleCloudBody = Fn(
    ([uvw, coverage, overcast]: [
      Node<'vec3'>,
      Node<'float'>,
      Node<'float'>,
    ]) => {
      const noise = sampleNoiseTex(uvw).rg
      const detail = sampleNoiseTex(
        uvw.mul(2.0).add(vec3(0.31, 0.17, 0.51)),
      ).r
      const localHeight = mix(noise.r, detail, 0.23).toVar()

      If(overcast.greaterThan(0.001), () => {
        const rotXZ = vec2(
          uvw.x.mul(0.7986).sub(uvw.z.mul(0.6018)),
          uvw.x.mul(0.6018).add(uvw.z.mul(0.7986)),
        )
        const macroUV = vec3(
          rotXZ.x.mul(0.37),
          uvw.y.mul(0.65),
          rotXZ.y.mul(0.37),
        ).add(vec3(0.43, 0.19, 0.71))
        const macro = sampleNoiseTex(macroUV).rg
        const warpedUV = uvw.add(
          vec3(macro.g.sub(0.5), float(0.0), macro.r.sub(0.5)).mul(0.22),
        )
        const warped = sampleNoiseTex(warpedUV).r
        const stratus = mix(macro.r, warped, 0.52)
        localHeight.assign(
          mix(localHeight, mix(stratus, detail, 0.3), overcast.mul(0.58)),
        )
      })

      const shape = localHeight
        .add(noise.g.sub(0.4).mul(mix(0.14, 0.13, overcast)))
        .toVar()
      const clearEdge = float(0.83).sub(coverage.mul(0.39))
      const overcastEdge = mix(
        0.4,
        0.28,
        clamp(overcast.sub(0.2).mul(1.25), 0.0, 1.0),
      )
      const edge = mix(clearEdge, overcastEdge, overcast)
      const feather = mix(0.27, 0.36, overcast).toVar()

      const out = float(0.0).toVar()
      if (fineDetail) {
        const body = smoothstep(0.48, 0.72, noise.r)
        const weight = mix(body, 0.4, overcast)
        shape.subAssign(
          float(0.13).mul(float(1.0).sub(body)).mul(float(1.0).sub(overcast)),
        )
        const weights = vec3(0.32, 0.17, 0.1)
        const bias = vec3(0.64, 0.67, 0.67)
        const maxPossible = shape.add(
          weight.mul(dot(weights, vec3(1.0).sub(bias))),
        )
        If(maxPossible.greaterThan(edge), () => {
          const billow = sampleNoiseTex(uvw.zxy.mul(4.3)).r
          const curl = sampleNoiseTex(uvw.yzx.mul(10.7)).r
          const wisps = sampleNoiseTex(uvw.mul(24.7)).r
          shape.addAssign(
            weight.mul(dot(weights, vec3(billow, curl, wisps).sub(bias))),
          )
          feather.mulAssign(0.46)
          out.assign(smoothstep(edge, edge.add(feather), shape))
        })
      } else {
        out.assign(smoothstep(edge, edge.add(feather), shape))
      }
      return vec2(out, localHeight)
    },
  )

  const erodeCloudBody = Fn(
    ([uvw, density, strength]: [
      Node<'vec3'>,
      Node<'float'>,
      Node<'float'>,
    ]) => {
      const erosion = sampleNoiseTex(uvw).g.mul(strength)
      return clamp(
        density.sub(erosion).div(max(float(1.0).sub(erosion), 0.001)),
        0.0,
        1.0,
      )
    },
  )

  const cloudLayerBody = Fn(
    ([q, h, coverageScale]: [Node<'vec3'>, Node<'float'>, Node<'float'>]) => {
      const out = float(0.0).toVar()
      If(h.greaterThan(0.0).and(h.lessThan(1.0)), () => {
        const weather = sampleCloudWeather(
          q.xz.div(96000.0).add(vec2(0.37, 0.59)),
        )
        const overcast = smoothstep(0.55, 0.95, coverageScale)
        const rawCoverage = weather.r.mul(coverageScale).mul(2.45)
        const coverage = clamp(rawCoverage, 0.0, 1.0).toVar()
        If(overcast.greaterThan(0.001), () => {
          const macroXZ = vec2(
            q.x.mul(0.866).sub(q.z.mul(0.5)),
            q.x.mul(0.5).add(q.z.mul(0.866)),
          )
          const macroWeather = sampleCloudWeather(
            macroXZ.div(155000.0).add(vec2(0.11, 0.73)),
          )
          const floorCov = mix(
            0.68,
            0.98,
            macroWeather.r.mul(0.6).add(weather.r.mul(0.4)),
          )
          coverage.assign(
            clamp(max(rawCoverage, floorCov.mul(overcast)), 0.0, 1.0),
          )
        })
        If(coverage.greaterThanEqual(0.03), () => {
          const baseHeight = mix(
            float(0.04).add(weather.b.mul(0.2)),
            float(0.09).add(weather.b.mul(0.06)),
            overcast,
          )
          const y = h.sub(baseHeight).div(float(1.0).sub(baseHeight))
          If(y.greaterThan(0.0), () => {
            const shapeUV = vec3(
              q.x.add(h.mul(240.0)),
              q.y.mul(1.25),
              q.z.sub(h.mul(180.0)),
            ).div(9400.0)
            const bodySample = sampleCloudBody(shapeUV, coverage, overcast)
            const mass = bodySample.x
            const localHeight = bodySample.y
            const top = mix(
              mix(0.43, 0.94, weather.g).add(localHeight.sub(0.5).mul(0.38)),
              mix(0.68, 0.92, weather.g),
              overcast.mul(0.5),
            )
            const base = smoothstep(
              0.0,
              mix(0.2, 0.12, weather.g).add(overcast.mul(0.12)),
              y,
            )
            const crown = float(1.0).sub(smoothstep(top.mul(0.45), top, y))
            out.assign(
              base
                .mul(crown)
                .mul(mass)
                .mul(smoothstep(0.03, 0.35, coverage)),
            )
          })
        })
      })
      return out
    },
  )

  return {
    sampleNoiseTex,
    sampleCloudWeather,
    sampleCloudBody,
    erodeCloudBody,
    cloudLayerBody,
  }
}

import { FXAAShader } from 'three/addons/shaders/FXAAShader.js'
/** Post stack shader sources and the shared GLSL chunks they build on. */
import { composeShader } from 'tinker-share/shaders/composeShader'
import {
  acesGLSL,
  depthGLSL,
  lumaGLSL,
} from 'tinker-share/shaders/postprocessing/chunks'
import quadVert from './quad.vert?raw'
import gbufferVert from './gbuffer.vert?raw'
import gbufferFrag from './gbuffer.frag?raw'
import roadPuddles from '../track/roadPuddles.glsl?raw'
import resolveFrag from './resolve.frag?raw'
import cocFrag from './coc.frag?raw'
import bokehFrag from './bokeh.frag?raw'
import dofCompositeFrag from './dofComposite.frag?raw'
import tileMaxFrag from './tileMax.frag?raw'
import neighbourMaxFrag from './neighbourMax.frag?raw'
import motionBlurFrag from './motionBlur.frag?raw'
import bloomPrefilterFrag from './bloomPrefilter.frag?raw'
import bloomDownFrag from './bloomDown.frag?raw'
import bloomUpFrag from './bloomUp.frag?raw'
import compositeFrag from './composite.frag?raw'
import finishFrag from './finish.frag?raw'
import lensRainGLSL from './lensRain.glsl?raw'
/** Circle-of-confusion model shared by the CoC prepass and composite: `uFarCoC` keeps far-field defocus on even with the thin lens off, while `uNearGuard` protects the cockpit halo (~0.3 m from the lens). */
import cocGLSL from './coc.glsl?raw'

const chunks = {
  DEPTH_GLSL: depthGLSL,
  ACES_GLSL: acesGLSL,
  LUMA_GLSL: lumaGLSL,
  COC_GLSL: cocGLSL,
  LENS_RAIN_GLSL: lensRainGLSL,
  ROAD_PUDDLES_GLSL: roadPuddles,
}

export const QUAD_VERT = quadVert
export const GBUFFER_VERT = gbufferVert
export const GBUFFER_FRAG = composeShader(gbufferFrag, chunks)
export const RESOLVE_FRAG = composeShader(resolveFrag, chunks)
export const COC_FRAG = composeShader(cocFrag, chunks)
export const BOKEH_FRAG = bokehFrag
export const DOF_COMPOSITE_FRAG = composeShader(dofCompositeFrag, chunks)
export const TILE_MAX_FRAG = tileMaxFrag
export const NEIGHBOUR_MAX_FRAG = neighbourMaxFrag
export const MOTION_BLUR_FRAG = composeShader(motionBlurFrag, chunks)
export const BLOOM_PREFILTER_FRAG = composeShader(bloomPrefilterFrag, chunks)
export const BLOOM_DOWN_FRAG = bloomDownFrag
export const BLOOM_UP_FRAG = bloomUpFrag
export const COMPOSITE_FRAG = composeShader(compositeFrag, chunks)
export const FINISH_FRAG = composeShader(finishFrag, chunks)

export const FXAA_FRAG = composeShader(
  FXAAShader.fragmentShader
    .replace('void main()', '/*__LENS_RAIN_GLSL__*/\nvoid main()')
    .replace(
      'gl_FragColor = ApplyFXAA( tDiffuse, resolution.xy, vUv );',
      'vec4 color = ApplyFXAA( tDiffuse, resolution.xy, vUv );\n gl_FragColor = vec4(applyLensRain(color.rgb), color.a);',
    ),
  chunks,
)

/** Post stack shader sources for Formula GP and the shared GLSL chunks they build on. */
import { composeShader } from '../../lib/shaders/composeShader'
import { fxaaGLSL, taaGLSL } from './antiAliasing'
import { acesGLSL, depthGLSL, lumaGLSL } from './chunks'
import roadPuddles from '../../scenes/track/shaders/roadPuddles.glsl?raw'
import quadVert from './formula/quad.vert?raw'
import gbufferVert from './formula/gbuffer.vert?raw'
import gbufferFrag from './formula/gbuffer.frag?raw'
import resolveFrag from './formula/resolve.frag?raw'
import cocFrag from './formula/coc.frag?raw'
import bokehFrag from './formula/bokeh.frag?raw'
import dofCompositeFrag from './formula/dofComposite.frag?raw'
import tileMaxFrag from './formula/tileMax.frag?raw'
import neighbourMaxFrag from './formula/neighbourMax.frag?raw'
import motionBlurFrag from './formula/motionBlur.frag?raw'
import bloomPrefilterFrag from './formula/bloomPrefilter.frag?raw'
import bloomDownFrag from './formula/bloomDown.frag?raw'
import bloomUpFrag from './formula/bloomUp.frag?raw'
import compositeFrag from './formula/composite.frag?raw'
import finishFrag from './formula/finish.frag?raw'
import lensRainGLSL from './formula/lensRain.glsl?raw'
/** Circle-of-confusion model shared by the CoC prepass and composite: `uFarCoC` keeps far-field defocus on even with the thin lens off, while `uNearGuard` protects the cockpit halo (~0.3 m from the lens). */
import cocGLSL from './formula/coc.glsl?raw'
import roadReflectionCompositeFrag from './formula/roadReflectionComposite.frag?raw'

const CHUNKS = {
  FXAA_GLSL: fxaaGLSL,
  TAA_GLSL: taaGLSL,
  DEPTH_GLSL: depthGLSL,
  ACES_GLSL: acesGLSL,
  LUMA_GLSL: lumaGLSL,
  COC_GLSL: cocGLSL,
  LENS_RAIN_GLSL: lensRainGLSL,
  ROAD_PUDDLES_GLSL: roadPuddles,
}

export const QUAD_VERT = quadVert
export const GBUFFER_VERT = gbufferVert
export const GBUFFER_FRAG = composeShader(gbufferFrag, CHUNKS)
export const RESOLVE_FRAG = composeShader(resolveFrag, CHUNKS)
export const COC_FRAG = composeShader(cocFrag, CHUNKS)
export const BOKEH_FRAG = bokehFrag
export const DOF_COMPOSITE_FRAG = composeShader(dofCompositeFrag, CHUNKS)
export const TILE_MAX_FRAG = tileMaxFrag
export const NEIGHBOUR_MAX_FRAG = neighbourMaxFrag
export const MOTION_BLUR_FRAG = composeShader(motionBlurFrag, CHUNKS)
export const BLOOM_PREFILTER_FRAG = composeShader(bloomPrefilterFrag, CHUNKS)
export const BLOOM_DOWN_FRAG = bloomDownFrag
export const BLOOM_UP_FRAG = bloomUpFrag
export const COMPOSITE_FRAG = composeShader(compositeFrag, CHUNKS)
export const FINISH_FRAG = composeShader(finishFrag, CHUNKS)
export const ROAD_REFLECTION_COMPOSITE_FRAG = roadReflectionCompositeFrag

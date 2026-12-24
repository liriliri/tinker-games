/** Post stack shader sources and the shared GLSL chunks they build on. */
import { composeShader } from 'tinker-share/shaders/composeShader'
import quadVert from './postfxShaders/quad.vert?raw'
import gbufferVert from './postfxShaders/gbuffer.vert?raw'
import gbufferFrag from './postfxShaders/gbuffer.frag?raw'
import resolveFrag from './postfxShaders/resolve.frag?raw'
import cocFrag from './postfxShaders/coc.frag?raw'
import bokehFrag from './postfxShaders/bokeh.frag?raw'
import dofCompositeFrag from './postfxShaders/dofComposite.frag?raw'
import tileMaxFrag from './postfxShaders/tileMax.frag?raw'
import neighbourMaxFrag from './postfxShaders/neighbourMax.frag?raw'
import motionBlurFrag from './postfxShaders/motionBlur.frag?raw'
import bloomPrefilterFrag from './postfxShaders/bloomPrefilter.frag?raw'
import bloomDownFrag from './postfxShaders/bloomDown.frag?raw'
import bloomUpFrag from './postfxShaders/bloomUp.frag?raw'
import compositeFrag from './postfxShaders/composite.frag?raw'
import finishFrag from './postfxShaders/finish.frag?raw'
/** Depth helpers shared by AO-aware passes. */
import depthGLSL from './postfxShaders/depth.glsl?raw'
/** Stephen Hill's fitted ACES RRT/ODT keeps highlight hue and film-like desaturation, chosen over three's cheaper built-in Narkowicz curve. */
import acesGLSL from './postfxShaders/aces.glsl?raw'
import lumaGLSL from './postfxShaders/luma.glsl?raw'
/** Circle-of-confusion model shared by the CoC prepass and composite: `uFarCoC` keeps far-field defocus on even with the thin lens off, while `uNearGuard` protects the cockpit halo (~0.3 m from the lens). */
import cocGLSL from './postfxShaders/coc.glsl?raw'

const chunks = {
  DEPTH_GLSL: depthGLSL,
  ACES_GLSL: acesGLSL,
  LUMA_GLSL: lumaGLSL,
  COC_GLSL: cocGLSL,
}

export const QUAD_VERT = quadVert
export const GBUFFER_VERT = gbufferVert
export const GBUFFER_FRAG = gbufferFrag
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

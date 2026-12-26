import { createTextureWorker } from 'tinker-share/lib/textures/worker'
import { crater } from 'tinker-share/textures/decals/crater'
import { leaf } from 'tinker-share/textures/masks/leaf'
import { seaDetail } from 'tinker-share/textures/masks/seaDetail'
import { wetness } from 'tinker-share/textures/masks/wetness'
import { brick } from 'tinker-share/textures/materials/brick'
import { pouredConcrete } from 'tinker-share/textures/materials/pouredConcrete'
import { slab } from 'tinker-share/textures/materials/slab'
import { steel } from 'tinker-share/textures/materials/steel'
import { rock } from 'tinker-share/textures/terrain/rock'

// Only the textures the battlefield bakes — the worker bundle carries
// nothing else from the shared library.
const recipes = [
  brick,
  pouredConcrete,
  slab,
  steel,
  crater,
  leaf,
  seaDetail,
  wetness,
  rock,
]

createTextureWorker(async (recipe) =>
  recipes.find((definition) => definition.id === recipe),
)

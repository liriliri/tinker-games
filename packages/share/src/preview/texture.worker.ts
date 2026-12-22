import { createTextureWorker } from '../lib/textures/worker'
import { textures } from '../textures/catalog'

// The preview browses every texture in the package, so its worker resolves
// recipes through the full catalogue.
createTextureWorker(async (recipe) => {
  const entry = textures.find((texture) => texture.id === recipe)
  if (!entry) return undefined
  return entry.load()
})

/** Terrain, run-off, verge and service road around the circuit. */
import { terrainFieldPart } from './terrainField'
import { terrainMeshPart } from './terrainMesh'
import { runOffPart } from './runOff'
import { vergePart } from './verge'

export { FIELD_PITCH } from './terrainShared'
export {
  type TerrainGrid,
  terrainCell,
  shadeWoodlandFloor,
  sampleTerrainHeight,
} from './terrainMesh'

export const terrainPart = {
  ...terrainFieldPart,
  ...terrainMeshPart,
  ...runOffPart,
  ...vergePart,
}

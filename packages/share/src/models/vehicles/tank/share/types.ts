/** Factory paint: body / light / dark panels tinted through the camo map. */
export interface TankPalette {
  body: number
  light: number
  dark: number
}

/**
 * Kit blueprint for a Battle City tank.
 *
 * Dimensions are metres from claude-tanks (hull AABB + turret/gun anchors);
 * buildTank normalises them into a single cell.
 */
export interface TankKitSpec {
  /** Hull width / height / length in metres. */
  hull: { w: number; h: number; l: number }
  /** Turret size and centre offset on the hull roof (metres, +Z forward). */
  turret: { w: number; h: number; l: number; z: number }
  /** Main gun length and calibre radius in metres. */
  gun: { length: number; radius: number }
  /** Road-wheel count along each track. */
  wheels: number
  style: 'patton' | 'abrams' | 'challenger'
  /**
   * Overall beam scale (tracks + hull). Default 1; basic is narrower so it
   * reads apart from the short fast Patton.
   */
  widthScale?: number
  /**
   * Light and fast silhouette: slimmer tread, no muzzle brake, rear stowage
   * box instead of the commander's smoke.
   */
  fast?: boolean
  /** Factory paint for this tank. */
  palette: TankPalette
}

/** Options every tank model accepts. */
export interface TankOptions {
  palette?: TankPalette
  hullLength?: number
}

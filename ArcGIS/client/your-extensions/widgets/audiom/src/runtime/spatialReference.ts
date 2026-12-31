/** EPSG / Esri well-known ids this widget branches on. Do not widen a check by mixing these. */
export const Wkid = {
  /** CRS:84, the geographic code some floor queries report instead of 4326. */
  Crs84: 84,
  Wgs84: 4326,
  Nad83: 4269,
  WebMercator: 3857,
  WebMercatorAuxSphere: 102100,
  WebMercatorOld: 102113,
  /** Retired Google Spherical Mercator. Viewpoint JSON still uses it. */
  WebMercatorGoogle: 900913
} as const

/** Half the width of the Web Mercator world, in meters. */
export const WEB_MERCATOR_HALF_WORLD = 20037508.342789244

/**
 * Esri zoom-0 scale. zoom = log2(this / scale). Map Settings stores that
 * zoom as-is, one level above the Audiom/Mapbox equivalent.
 */
export const ESRI_ZOOM_0_SCALE = 591657527.591555

const WEB_MERCATOR_WKIDS = new Set<number>([
  Wkid.WebMercator,
  Wkid.WebMercatorAuxSphere,
  Wkid.WebMercatorOld
])

/** 3857 family used by drawn views and layer queries. Does not include 900913. */
export function isWebMercatorWkid (wkid?: number): boolean {
  return wkid != null && WEB_MERCATOR_WKIDS.has(wkid)
}

/** Viewpoint JSON may still carry the retired Google code. */
export function isWebMercatorViewpointWkid (wkid?: number): boolean {
  return isWebMercatorWkid(wkid) || wkid === Wkid.WebMercatorGoogle
}

export function webMercatorToLonLat (x: number, y: number): { longitude: number, latitude: number } {
  return {
    longitude: (x / WEB_MERCATOR_HALF_WORLD) * 180,
    latitude: (Math.atan(Math.exp((y / WEB_MERCATOR_HALF_WORLD) * Math.PI)) * 360) / Math.PI - 90
  }
}

/** Inverse of webMercatorToLonLat. Used when a view extent is already in meters. */
export function lonLatToWebMercator (longitude: number, latitude: number): { x: number, y: number } {
  return {
    x: longitude * WEB_MERCATOR_HALF_WORLD / 180,
    y: Math.log(Math.tan(Math.PI / 4 + latitude * Math.PI / 360)) * WEB_MERCATOR_HALF_WORLD / Math.PI
  }
}

/** Web Mercator does not reach the poles. A zoomed-out view's y is past this. */
const MERCATOR_LATITUDE_LIMIT = 85.05112878

/**
 * A runtime navigation fence, [west, south, east, north]. Esri wraps a view
 * wider than the world, such as zoom 2, into ±180, so the west corner comes
 * back east of the east corner. That box is rejected. A wrapped or worldwide
 * view fences to the world instead of being sent as west > east.
 */
export function usableNavigationExtent (
  west?: number,
  south?: number,
  east?: number,
  north?: number
): [number, number, number, number] | undefined {
  if (west == null || south == null || east == null || north == null) return undefined
  if (![west, south, east, north].every((value) => Number.isFinite(value))) return undefined
  const longitudes = west < east
    ? clampLongitude(west, east)
    : [-180, 180] as const
  const southClamped = Math.max(-MERCATOR_LATITUDE_LIMIT, Math.min(MERCATOR_LATITUDE_LIMIT, south))
  const northClamped = Math.max(-MERCATOR_LATITUDE_LIMIT, Math.min(MERCATOR_LATITUDE_LIMIT, north))
  if (!(longitudes[0] < longitudes[1] && southClamped < northClamped)) return undefined
  return [longitudes[0], southClamped, longitudes[1], northClamped]
}

function clampLongitude (west: number, east: number): readonly [number, number] {
  const clampedWest = Math.max(-180, west)
  const clampedEast = Math.min(180, east)
  return clampedWest < clampedEast ? [clampedWest, clampedEast] : [-180, 180]
}

/**
 * Geographic fence for a Web Mercator view, without Esri's ±180 wrap.
 * A view at least as wide as the world is the world.
 */
export function navigationExtentFromWebMercator (
  xmin: number,
  ymin: number,
  xmax: number,
  ymax: number
): [number, number, number, number] | undefined {
  if (![xmin, ymin, xmax, ymax].every((value) => Number.isFinite(value))) return undefined
  if (!(xmin < xmax) || !(ymin < ymax)) return undefined
  const spansWorld = xmax - xmin >= WEB_MERCATOR_HALF_WORLD * 2
  const southwest = webMercatorToLonLat(xmin, ymin)
  const northeast = webMercatorToLonLat(xmax, ymax)
  return usableNavigationExtent(
    spansWorld ? -180 : southwest.longitude,
    southwest.latitude,
    spansWorld ? 180 : northeast.longitude,
    northeast.latitude
  )
}

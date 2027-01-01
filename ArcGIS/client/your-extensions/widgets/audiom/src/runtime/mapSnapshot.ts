import type { HostRecord, SourceSnapshot } from '@xrnavigation/audiom-runtime/contract'
import { MapType } from '@xrnavigation/audiom-embedder/dist/AudiomSource'
import { isDataSourceLayerType, isRasterLayerType } from '../utils/mapEnums'
import { ALL_FEATURES_WHERE, ALL_FIELDS, CATEGORY_FIELDS, DEFAULT_OBJECT_ID_FIELD, DISPLAY_NAME_FIELDS, MAX_CATEGORY_LENGTH, objectIdFieldOf, placeName, plainAttributes, queryFields } from './featureFields'
import { AUDIOM_AVATAR_LAYER_ID } from './chrome'
import { graphicName, loadMapModules } from './esriMapSurface'
import { applyConfiguredRules, rulesUrlForLayer } from './rulesStyle'
import { isWebMercatorWkid, usableNavigationExtent, webMercatorToLonLat, Wkid } from './spatialReference'

/** One source of the runtime contract's snapshot. */
export type SnapshotSource = SourceSnapshot['sources'][number]
type RecordGeometry = HostRecord['geometry']

/** A contract 1.3 source field. A heatmap's statistics are its `number` fields. */
export interface SourceField {
  name: string
  alias: string
  type: 'number' | 'string' | 'date' | 'other'
}

/**
 * A snapshot source with the layer's own field catalog and display field
 * (contract 1.3). The widget sends these only to a runtime that answered
 * hello with 1.3 or newer.
 */
export type CatalogSource = SnapshotSource & {
  fields?: SourceField[]
  displayField?: string | null
}

/** Rule outputs per attribute row for a source's rules file and map type: the runtime's evaluateRecords. */
export type EvaluateRecords = (
  rulesUrl: string,
  mapType: SnapshotSource['mapType'],
  attributes: Array<Record<string, unknown>>
) => Promise<Array<Record<string, unknown> | null>>

/**
 * The runtime snapshot, plus what only the widget reads: the queried layer
 * copies the paint uses, and the configured sources whose eye is off.
 * Send `{ sources }` alone; the contract rejects any other key.
 */
/** West, south, east, north in longitude and latitude. */
export interface GeographicExtent {
  west: number
  south: number
  east: number
  north: number
}

/**
 * What a step can already name. `layer` means the sources were loaded whole,
 * so a step does not query again. An extent is the neighborhood last queried
 * around the avatar; a step outside it has to refresh before it is spoken.
 */
export type SpeechCoverage = GeographicExtent | 'layer'

export interface MapSnapshot extends SourceSnapshot {
  sources: CatalogSource[]
  /** Configured sources with the eye off: in the legend, not navigable. */
  unavailable: string[]
  queriedLayers?: SnapshotLayer[]
  /**
   * Not sent to the runtime. The widget uses it to decide whether the next
   * step already has its feature.
   */
  coverage?: SpeechCoverage
  /**
   * Filtered extent of layers loaded whole. The navigation wall uses this
   * instead of the camera. A Kauai viewpoint is not the state of Hawaii.
   */
  loadedExtent?: GeographicExtent
}

/** Every record in the snapshot, across its sources. */
export function snapshotRecords (snapshot: SourceSnapshot): HostRecord[] {
  return snapshot.sources.flatMap((source) => source.records)
}

/** Same fallback as Audiom-Front-End esriLayerSync. A mismatch misses the eye toggle. */
export const FALLBACK_LAYER_SOURCE_ID = 'layer'

export function layerSourceId (layer?: { id?: string, title?: string } | null): string {
  return layer?.id || layer?.title || FALLBACK_LAYER_SOURCE_ID
}

export interface SnapshotFeature {
  attributes?: Record<string, unknown>
  geometry?: {
    type?: string
    x?: number
    y?: number
    longitude?: number
    latitude?: number
    paths?: number[][][]
    rings?: number[][][]
  }
}

export interface SnapshotLayer {
  id?: string
  title?: string
  type?: string
  visible?: boolean
  geometryType?: string
  /** False when the layer is outside the current scale. Those features stay navigable. */
  scaleVisible?: boolean
  objectIdField?: string
  /** Esri field used as the feature's display name, when the layer publishes one. */
  displayField?: string
  /** Native popup title. A {field} title is the plot name the tooltip shows. */
  popupTemplate?: { title?: string }
  /** Service field catalog. Aliases and units are the statistic labels. */
  fields?: Array<{
    name?: string
    alias?: string
    type?: string
  }>
  createQuery?: () => {
    where?: string
    outFields?: string[]
    returnGeometry?: boolean
    outSpatialReference?: { wkid: number }
    geometry?: unknown
    spatialRelationship?: string
    /** Map time filter. Copied from the layer so the count matches the embed. */
    timeExtent?: { start?: Date | null, end?: Date | null } | null
    num?: number
    start?: number
    resultOffset?: number
    outStatistics?: Array<{
      onStatisticField?: string
      outStatisticFieldName?: string
      statisticType?: string
    }>
  }
  queryFeatures?: (query: unknown) => Promise<{
    features?: SnapshotFeature[]
    exceededTransferLimit?: boolean
  }>
  /** Service total. The legend uses this when geometry pages come back short. */
  queryFeatureCount?: (query: unknown) => Promise<number | { count?: number }>
  /** Queried service total. Not a contract field. */
  serviceFeatureCount?: number
  /** Resolves when the layer can be queried. Absent means query immediately. */
  when?: () => Promise<unknown>
  load?: () => Promise<unknown>
  /** Nested operational layers. Group layers are not queried themselves. */
  layers?: { forEach: (fn: (layer: SnapshotLayer) => void) => void }
  /** Map-image and subtype children. Queried when the parent has no query. */
  sublayers?: { forEach: (fn: (layer: SnapshotLayer) => void) => void }
  /** True for a basemap layer. Those are not data sources. */
  isBasemap?: boolean
  listMode?: string
  /** Feature service URL. Used to match a configured source map type. */
  url?: string
  /** The map's own feature filter. A floor picker is rewritten, not hardcoded. */
  definitionExpression?: string | null
  /** Map time filter. The embed counts only features inside it. */
  timeExtent?: { start?: Date | null, end?: Date | null } | null
  /** Esri floor-aware layers name the floor field here. */
  floorInfo?: { field?: string } | null
  /** Floor catalog. The rules file excludes Level; this layer has no use type. */
  floorCatalog?: boolean
  /** Rules file evaluated onto this layer's features. Null when none applied. */
  rulesRef?: string
  /** Test double. Production layers are read through queryFeatures. */
  features?: SnapshotFeature[]
  /** Esri spatial reference. Prototype getter; read it, do not spread the layer. */
  spatialReference?: { wkid?: number, latestWkid?: number, wkt?: string }
  /** Service extent. A national extract is wide even when the feature count is a city's. */
  fullExtent?: SnapshotRawExtent
  /** Filtered extent. A State = 'Hawaii' clause is not the national service extent. */
  /** Filtered geographic extent when this copy was loaded whole. Not a contract field. */
  loadedExtent?: GeographicExtent
  queryExtent?: (query: unknown) => Promise<{ extent?: SnapshotRawExtent } | SnapshotRawExtent>
  /** How this copy was queried. Not a contract field. */
  queryMode?: 'whole' | 'neighborhood' | 'view' | 'page'
  /** Envelope used when queryMode is neighborhood. */
  speechCoverage?: GeographicExtent
}

export interface SnapshotRawExtent {
  xmin?: number
  ymin?: number
  xmax?: number
  ymax?: number
  spatialReference?: { wkid?: number, latestWkid?: number, isWGS84?: boolean, isWebMercator?: boolean }
}

/** An Esri layer collection. Iterate it; it is not an array. */
export interface SnapshotLayerList {
  forEach: (fn: (layer: SnapshotLayer) => void) => void
}

export interface SnapshotMapSurface {
  allLayers?: SnapshotLayerList
  /** Basemap constituents. They ride in allLayers but are not data sources. */
  basemap?: {
    baseLayers?: SnapshotLayerList
    referenceLayers?: SnapshotLayerList
  }
}

export interface SnapshotMapView {
  map?: SnapshotMapSurface
  view?: {
    extent?: unknown
    map?: SnapshotMapSurface
  }
}

const FAMILY_BY_TYPE: Record<string, SnapshotSource['geometryFamily']> = {
  point: 'point',
  multipoint: 'point',
  polyline: 'line',
  polygon: 'polygon'
}

const FEATURE_LIMIT = 200
/** Indoor units are the rooms. The first service page is one floor, and every other room says Empty Space. */
const INDOOR_PAGE = 1000
const INDOOR_FEATURE_CAP = 5000
/** A local layer at or under this count is the map the user is on. Page it
 * whole. Manassas Park is 5031 parcels. A wide extract is not local just
 * because it is under this count: US forecast zones are 4157 polygons, and
 * one state outline is already about 2 MB. Those load around the avatar. */
const HEATMAP_FEATURE_CAP = 8000
/** Wider than a large county. Not downloaded whole, and not filtered by the camera. */
const WIDE_SPAN_DEGREES = 2
/**
 * A filtered extract this small is the map the user is on, even when the
 * state is wider than a county. Hawaii's 436 tracts are this. The US weather
 * zones are 4157 and stay a neighborhood. An unfiltered national count does
 * not use this cap.
 */
const LOCAL_FILTERED_CAP = 2000
/** Steps kept around the avatar so the next step is already named. */
const NEIGHBORHOOD_STEPS = 8
/** Mean Earth radius. Used only to place one grid step. */
const EARTH_RADIUS_METERS = 6371000
const METERS_PER_DEGREE = 111320
/** Pages of polygons under the indicator. A county can sit under many warnings. */
const INDICATOR_PAGE = 50
const INDICATOR_PAGE_CAP = 500
/** Object ids asked for when a page omitted the spoken column. */
const NAME_LOOKUP_CAP = 200
/** Floor so a 1 m step still contains the polygon underfoot. */
const NEIGHBORHOOD_MIN_METERS = 2000
/** Safety stop for one neighborhood. Not a reason to download the layer. */
const NEIGHBORHOOD_FEATURE_CAP = 400
const LAYER_LOAD_TIMEOUT = 'Audiom layer load timed out'

const STEP_OFFSET: Record<string, number> = {
  up: 0,
  down: 180,
  left: 270,
  right: 90
}

/** Several steps around a point, at least a couple of kilometres. */
export function neighborhoodAround (
  center: { longitude: number, latitude: number },
  stepMeters?: number
): GeographicExtent {
  const meters = Math.max(
    NEIGHBORHOOD_MIN_METERS,
    (stepMeters && stepMeters > 0 ? stepMeters : 1) * NEIGHBORHOOD_STEPS
  )
  const latDelta = meters / METERS_PER_DEGREE
  const cos = Math.cos(center.latitude * Math.PI / 180)
  const lonDelta = meters / (METERS_PER_DEGREE * Math.max(0.2, Math.abs(cos)))
  return {
    west: center.longitude - lonDelta,
    south: center.latitude - latDelta,
    east: center.longitude + lonDelta,
    north: center.latitude + latDelta
  }
}

export function extentContains (
  extent: GeographicExtent,
  point: { longitude: number, latitude: number }
): boolean {
  return point.longitude >= extent.west && point.longitude <= extent.east &&
    point.latitude >= extent.south && point.latitude <= extent.north
}

/** True when the step would be spoken before its feature is in the snapshot. */
export function needsSpeechCoverage (
  coverage: SpeechCoverage | undefined,
  point: { longitude: number, latitude: number } | null
): boolean {
  if (!point || !coverage || coverage === 'layer') return false
  return !extentContains(coverage, point)
}

/**
 * Where one grid step lands. Heading is degrees clockwise from north, the
 * same frame the runtime steps in. Left and right are strafes, not turns.
 */
export function stepTarget (
  origin: { longitude: number, latitude: number, heading?: number } | null,
  direction: string,
  stepMeters?: number
): { longitude: number, latitude: number } | null {
  if (!origin || !Number.isFinite(origin.longitude) || !Number.isFinite(origin.latitude)) return null
  const offset = STEP_OFFSET[direction]
  if (offset == null) return null
  const meters = stepMeters && stepMeters > 0 ? stepMeters : 1
  const bearing = ((origin.heading ?? 0) + offset) * Math.PI / 180
  const lat1 = origin.latitude * Math.PI / 180
  const lon1 = origin.longitude * Math.PI / 180
  const angular = meters / EARTH_RADIUS_METERS
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(angular) + Math.cos(lat1) * Math.sin(angular) * Math.cos(bearing)
  )
  const lon2 = lon1 + Math.atan2(
    Math.sin(bearing) * Math.sin(angular) * Math.cos(lat1),
    Math.cos(angular) - Math.sin(lat1) * Math.sin(lat2)
  )
  return {
    longitude: lon2 * 180 / Math.PI,
    latitude: lat2 * 180 / Math.PI
  }
}

function withTimeout<T> (pending: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(LAYER_LOAD_TIMEOUT)), ms)
    pending.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

/** The existing map is the visual surface. This describes its layers and features. */
export function snapshotFromMapView (
  jimuMapView: SnapshotMapView | undefined,
  dataSourceId: string,
  mapTypes?: readonly SnapshotMapTypeHint[]
): MapSnapshot {
  const sources: CatalogSource[] = []
  const unavailable: string[] = []
  const layers = jimuMapView?.view?.map?.allLayers || jimuMapView?.map?.allLayers
  if (!layers) return { sources, unavailable }
  const listed: SnapshotLayer[] = []
  layers.forEach((layer) => listed.push(layer))
  const floorFields = floorFieldsFromSnapshots(listed)

  const configured = visibilityHints(mapTypes)
  listed.forEach((layer) => {
    // The Source Configuration eye wins over a layer that has not applied
    // its web-map visibility yet. Units was still hidden while Levels was not.
    applyConfiguredVisibility(layer, mapTypes)
    if (isInternalLayer(layer)) return
    const hint = configured.length ? hintForLayer(layer, configured) : undefined
    // Data Sources lists Source Configurations. The indoor service folder
    // ("ArcGIS Indoors Sample Data WFL1") is on the map and is not one.
    if (configured.length && !hint) return
    const sourceId = layerSourceId(layer)
    const supported = hint
      ? hint.enabled !== false
      : !isRasterLayer(layer) && (
        isDataSourceLayerType(layer.type || '') ||
        (typeof layer.queryFeatures === 'function' && typeof layer.createQuery === 'function')
      )
    const hidden = hint ? hint.enabled === false : layer.visible === false
    // A configured or visible operational layer is a data source even before
    // its features are queried. Rule colors are painted later and must not
    // hide the layer. A configuration with its eye off stays a bound source,
    // so the legend counts it; the runtime is told it is unavailable.
    const bound = hint ? true : supported && !hidden
    const rulesUrl = rulesUrlForLayer(layer, mapTypes)
    const records: HostRecord[] = []
    const fields = contractFields(layer.fields)
    // The contract's types are read-only; recordCount is raised below.
    const source: { -readonly [K in keyof CatalogSource]: CatalogSource[K] } = {
      id: sourceId,
      name: hint?.title || layer.title || sourceId,
      geometryFamily: FAMILY_BY_TYPE[layer.geometryType || ''] || 'none',
      mapType: contractMapType(mapTypeForLayer(layer, mapTypes)),
      rulesRef: rulesUrl ? { type: 'url', url: rulesUrl } : null,
      disposition: bound ? 'bound' : 'visualOnly',
      // The service total, when the geometry page was dropped. Raised below
      // if more records were actually emitted.
      recordCount: layer.serviceFeatureCount || 0,
      status: { type: 'complete' },
      records,
      ...(fields && { fields }),
      displayField: layer.displayField || null
    }
    sources.push(source)
    // Out of scale stays navigable. A closed eye does not.
    if (hint && hint.enabled === false) unavailable.push(sourceId)
    const features = (layer as SnapshotLayer & { features?: SnapshotFeature[] }).features
    if (!features?.length) return
    // A hidden configuration is still a layer with features. Dropping them
    // made the legend count 0. The eye, not this count, decides navigation.
    if ((!supported || hidden) && !hint) return
    const cap = isFloorLayer(layer, floorFields)
      ? INDOOR_FEATURE_CAP
      : Math.min(HEATMAP_FEATURE_CAP, Math.max(features.length, FEATURE_LIMIT))
    for (const feature of features.slice(0, cap)) {
      const record = featureRecord(dataSourceId, sourceId, layer, feature, Boolean(rulesUrl))
      if (record) records.push(record)
    }
    source.recordCount = Math.max(source.recordCount, records.length)
  })
  return { sources, unavailable }
}

/**
 * The record for a graphic the map hit-tested, keyed and named as the
 * snapshot would carry it, so the runtime knows a record it already holds.
 * Its geometry is not sent: the hit is in the view's projection, and the
 * runtime plays the hit where the avatar stands.
 */
export function hitRecord (
  dataSourceId: string,
  layer: SnapshotLayer,
  feature: SnapshotFeature,
  mapTypes?: readonly SnapshotMapTypeHint[]
): HostRecord {
  const sourceId = layerSourceId(layer)
  const hasRules = Boolean(rulesUrlForLayer(layer, mapTypes))
  return { ...recordFields(dataSourceId, sourceId, layer, feature, hasRules), geometry: null }
}

/** The contract names Travel `standard`. */
function contractMapType (mapType: string): SnapshotSource['mapType'] {
  if (mapType === MapType.Heatmap) return 'heatmap'
  if (mapType === MapType.Indoor) return 'indoor'
  return 'standard'
}

/**
 * Query features already on the Esri map and return a snapshot Audiom can load.
 * Does not fetch layer URLs and does not invent geometry.
 */
export interface SnapshotMapTypeHint {
  id?: string
  title?: string
  url?: string
  mapType?: string
  /** Absolute or root-relative rules file. Resolved by the caller. */
  rulesFileUrl?: string
  /**
   * Source Configuration eye. When any hint sets this, Data Sources lists
   * those configurations only, and the eye follows this flag.
   */
  enabled?: boolean
}

/** Hints that name a Source Configuration and its eye. Map-type-only hints do not. */
function visibilityHints (hints: readonly SnapshotMapTypeHint[] | undefined): SnapshotMapTypeHint[] {
  return (hints || []).filter((hint) =>
    typeof hint.enabled === 'boolean' && Boolean(hint.id || hint.title || hint.url)
  )
}

function featureServiceUrl (url: string): string {
  return url.split('?')[0].replace(/\/+$/, '').toLowerCase()
}

function sameFeatureUrl (layerUrl: string, hintUrl: string): boolean {
  return featureServiceUrl(layerUrl) === featureServiceUrl(hintUrl)
}

/**
 * Id, then the exact feature-service URL, then the title. A parent folder
 * named after the service must not match a child configuration.
 */
function hintForLayer (
  layer: SnapshotLayer,
  hints: readonly SnapshotMapTypeHint[]
): SnapshotMapTypeHint | undefined {
  const id = layer.id || ''
  const title = layer.title || ''
  const url = layer.url || ''
  return hints.find((hint) => Boolean(hint.id && id && hint.id === id)) ||
    hints.find((hint) => Boolean(hint.url && url && sameFeatureUrl(url, hint.url))) ||
    hints.find((hint) => Boolean(hint.title && title && hint.title === title))
}

/** The configuration eye is what Data Sources shows, and what the map draws. */
function applyConfiguredVisibility (
  layer: SnapshotLayer,
  hints: readonly SnapshotMapTypeHint[] | undefined
): void {
  const configured = visibilityHints(hints)
  if (!configured.length) return
  const hint = hintForLayer(layer, configured)
  if (!hint) return
  layer.visible = hint.enabled !== false
}

function audiomMapType (value: string | undefined): string {
  if (value === MapType.Heatmap || value === MapType.Indoor || value === MapType.Travel) return value
  return MapType.Travel
}

function mapTypeForLayer (
  layer: SnapshotLayer,
  hints: readonly SnapshotMapTypeHint[] | undefined
): string {
  if (!hints?.length) return MapType.Travel
  const id = layer.id || ''
  const title = layer.title || ''
  const url = layer.url || ''
  const hint = hints.find((item) => {
    if (!item.mapType) return false
    if (item.id && id && item.id === id) return true
    if (item.title && title && item.title === title) return true
    if (item.url && url && (url === item.url || url.startsWith(item.url) || item.url.startsWith(url))) return true
    return false
  })
  if (hint) return audiomMapType(hint.mapType)
  // Experience Builder layer ids often differ from the widget source id.
  // One configured heatmap source is the map the panel was asked to draw.
  const configured = hints.filter((item) => item.mapType)
  if (configured.length === 1) return audiomMapType(configured[0].mapType)
  return MapType.Travel
}

/** Basemap base and reference layers. They ride in allLayers, sometimes as a different object. */
function basemapMembers (map: SnapshotMapSurface | undefined): {
  layers: Set<SnapshotLayer>
  ids: Set<string>
  titles: Set<string>
} {
  const layers = new Set<SnapshotLayer>()
  const ids = new Set<string>()
  const titles = new Set<string>()
  const note = (layer: SnapshotLayer) => {
    layers.add(layer)
    if (layer.id) ids.add(layer.id)
    if (layer.title) titles.add(layer.title)
  }
  map?.basemap?.baseLayers?.forEach(note)
  map?.basemap?.referenceLayers?.forEach(note)
  return { layers, ids, titles }
}

function isBasemapMember (
  layer: SnapshotLayer,
  members: { layers: Set<SnapshotLayer>, ids: Set<string>, titles: Set<string> }
): boolean {
  if (members.layers.has(layer)) return true
  // allLayers can hold a wrapper that is not the same object as basemap.baseLayers.
  if (layer.id && members.ids.has(layer.id)) return true
  return Boolean(layer.title && members.titles.has(layer.title))
}

export async function snapshotFeaturesFromMapView (
  jimuMapView: SnapshotMapView | undefined,
  dataSourceId: string,
  mapTypes?: readonly SnapshotMapTypeHint[],
  viewExtent?: unknown,
  indicator?: { longitude: number, latitude: number },
  /** Rule outputs for the paint copies. Absent: the copies stay unstamped. */
  evaluate?: EvaluateRecords,
  /** Meters per step. A wide layer's neighborhood is several of these. */
  stepMeters?: number
): Promise<MapSnapshot> {
  const map = jimuMapView?.view?.map?.allLayers ? jimuMapView?.view?.map : jimuMapView?.map
  const layers = map?.allLayers
  if (!layers) return snapshotFromMapView(jimuMapView, dataSourceId)
  const basemapLayers = basemapMembers(map)
  const loaded: SnapshotLayer[] = []
  const pending: Array<Promise<void>> = []
  const queue: SnapshotLayer[] = []
  layers.forEach((layer) => queue.push(layer))
  for (let index = 0; index < queue.length; index += 1) {
    const layer = queue[index]
    const enqueue = (child: SnapshotLayer) => {
      if (!queue.includes(child)) queue.push(child)
    }
    layer.layers?.forEach(enqueue)
    layer.sublayers?.forEach(enqueue)
  }
  const floorFields = floorFieldsFromSnapshots(queue)
  const configured = visibilityHints(mapTypes)
  const processed = new Set<SnapshotLayer>()
  for (const layer of queue) {
    if (processed.has(layer)) continue
    processed.add(layer)
    // Basemap base and reference layers (terrain hillshade, say) ride in
    // allLayers but carry no features. Drop them before a force-load; the
    // hillshade tile service can hang and stall the whole snapshot.
    // Identity misses when allLayers holds a wrapper of the basemap layer.
    if (isBasemapMember(layer, basemapLayers)) continue
    // Apply the Source Configuration eye before copying. An indoor layer can
    // still report visible false while it loads; the copy would keep that.
    applyConfiguredVisibility(layer, mapTypes)
    const copy = layerCopy(layer)
    loaded.push(copy)
    if (isInternalLayer(layer)) continue
    const hint = configured.length ? hintForLayer(layer, configured) : undefined
    if (configured.length && !hint) continue
    // A Source Configuration is counted even when its eye is off. Skipping
    // the query is why Details, Facilities, Sites, and a not-yet-visible
    // Units all read 0. The eye still controls whether the map draws them.
    if (layer.visible === false && !hint) continue
    const canQuery = typeof layer.queryFeatures === 'function' && typeof layer.createQuery === 'function'
    // A configured layer may not expose queryFeatures until it loads. Waiting
    // here is what puts Units in the snapshot with Levels, not after it.
    const waitForLoad = Boolean(hint) && typeof layer.when === 'function'
    if (!canQuery && !waitForLoad) continue
    pending.push(queryLayerFeatures(
      layer,
      copy,
      viewExtent ?? jimuMapView?.view?.extent,
      indicator,
      floorFields,
      mapTypes,
      stepMeters
    ))
  }
  await Promise.all(pending)
  await projectLoadedFeatures(loaded)
  // Before rules. The augmenter appends levelName, and the Levels dropdown
  // reads levelOrdinal. Units only have a LEVEL_ID guid until this join.
  stampIndoorLevels(loaded, mapTypes)
  const view = {
    map: { allLayers: { forEach: (fn: (layer: SnapshotLayer) => void) => { loaded.forEach(fn) } } }
  }
  // The records carry the service attributes. The runtime evaluates each
  // source's rules file itself (rulesRef), so they must not be stamped first.
  const snapshot = snapshotFromMapView({ map: view.map }, dataSourceId, mapTypes)
  // After the snapshot. The paint reads rule colors from these copies.
  if (evaluate) {
    await applyConfiguredRules(loaded, mapTypes, (rulesUrl, layer, attributes) =>
      evaluate(rulesUrl, contractMapType(mapTypeForLayer(layer as SnapshotLayer, mapTypes)), attributes)
    )
  }
  snapshot.coverage = coverageOf(loaded)
  snapshot.queriedLayers = loaded
  // Rings win over a view-sized queryExtent. Tract 211.01 is the eastern
  // shore and 212.03 the south of Hawaiʻi island; a camera box never reaches
  // them. The pad keeps that shore inside the wall, not on it.
  expandLoadedExtents(loaded)
  snapshot.loadedExtent = padLoadedExtent(unionLoadedExtent(loaded))
  return snapshot
}

/**
 * The navigation fence, [west, south, east, north]. A map loaded whole is
 * fenced to that data. The camera is only a viewpoint: Hawaii's saved box is
 * Kauai, and that wall cuts the next island. A neighborhood stays on the
 * drawn view. The US weather extract is not a wall around the country.
 */
export function navigationFence (
  coverage: SpeechCoverage | undefined,
  data: GeographicExtent | undefined,
  view: readonly [number, number, number, number] | undefined
): [number, number, number, number] | undefined {
  if (coverage === 'layer' && data) {
    const fenced = usableNavigationExtent(data.west, data.south, data.east, data.north)
    if (fenced) return fenced
  }
  if (!view) return undefined
  return usableNavigationExtent(view[0], view[1], view[2], view[3])
}

/**
 * Shoreline margin. Tract 211.01's eastern shore is the service extent, so a
 * wall on that box cuts the tract. A few kilometres keeps the outer tracts
 * inside after the tangent-plane fence is taken from the box corners.
 */
const FENCE_PAD_DEGREES = 0.05

/** Grow a whole-loaded extent to every loaded ring. A query extent can be the camera. */
function expandLoadedExtents (layers: readonly SnapshotLayer[]): void {
  for (const layer of layers) {
    if (layer.queryMode !== 'whole') continue
    const rings = extentOfFeatures(layer.features)
    const union = unionGeographic(layer.loadedExtent, rings)
    if (union) layer.loadedExtent = union
  }
}

function padLoadedExtent (extent: GeographicExtent | undefined): GeographicExtent | undefined {
  if (!extent) return undefined
  return {
    west: extent.west - FENCE_PAD_DEGREES,
    south: extent.south - FENCE_PAD_DEGREES,
    east: extent.east + FENCE_PAD_DEGREES,
    north: extent.north + FENCE_PAD_DEGREES
  }
}

function unionGeographic (
  left: GeographicExtent | undefined,
  right: GeographicExtent | undefined
): GeographicExtent | undefined {
  if (!left) return right
  if (!right) return left
  return {
    west: Math.min(left.west, right.west),
    south: Math.min(left.south, right.south),
    east: Math.max(left.east, right.east),
    north: Math.max(left.north, right.north)
  }
}

/** Longitude and latitude box of loaded rings. Metres are skipped. */
function extentOfFeatures (
  features: readonly SnapshotFeature[] | undefined
): GeographicExtent | undefined {
  let west = Infinity
  let south = Infinity
  let east = -Infinity
  let north = -Infinity
  const visit = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return
    if (Math.abs(x) > 180 || Math.abs(y) > 90) return
    west = Math.min(west, x)
    south = Math.min(south, y)
    east = Math.max(east, x)
    north = Math.max(north, y)
  }
  for (const feature of features || []) {
    const geometry = feature.geometry
    if (!geometry) continue
    if (typeof geometry.x === 'number' && typeof geometry.y === 'number') visit(geometry.x, geometry.y)
    if (typeof geometry.longitude === 'number' && typeof geometry.latitude === 'number') {
      visit(geometry.longitude, geometry.latitude)
    }
    for (const ring of geometry.rings || []) {
      for (const point of ring) visit(point[0], point[1])
    }
    for (const path of geometry.paths || []) {
      for (const point of path) visit(point[0], point[1])
    }
  }
  if (!(west < east) || !(south < north)) return undefined
  return { west, south, east, north }
}

/** Union of the filtered extents recorded for layers that were loaded whole. */
export function unionLoadedExtent (
  layers: readonly SnapshotLayer[] | undefined
): GeographicExtent | undefined {
  let union: GeographicExtent | undefined
  for (const layer of layers || []) {
    if (layer.queryMode !== 'whole' || !layer.loadedExtent) continue
    const extent = layer.loadedExtent
    union = union
      ? {
          west: Math.min(union.west, extent.west),
          south: Math.min(union.south, extent.south),
          east: Math.max(union.east, extent.east),
          north: Math.max(union.north, extent.north)
        }
      : extent
  }
  return union
}

/**
 * Esri layer fields are prototype getters. A spread copy drops type,
 * geometryType, and displayField, so the menu never sees the layer.
 */
function layerCopy (layer: SnapshotLayer): SnapshotLayer & { features?: SnapshotFeature[] } {
  return {
    id: layer.id,
    title: layer.title,
    type: layer.type,
    visible: layer.visible,
    geometryType: layer.geometryType,
    scaleVisible: layer.scaleVisible,
    objectIdField: layer.objectIdField,
    displayField: layer.displayField,
    popupTemplate: layer.popupTemplate?.title ? { title: layer.popupTemplate.title } : undefined,
    spatialReference: layer.spatialReference,
    fields: fieldCatalog(layer.fields),
    url: layer.url,
    definitionExpression: layer.definitionExpression,
    floorInfo: layer.floorInfo?.field ? { field: layer.floorInfo.field } : undefined,
    isBasemap: layer.isBasemap,
    listMode: layer.listMode,
    features: layer.features
  }
}

/** Plain copies. Esri field objects are prototype getters and do not survive a spread. */
function fieldCatalog (fields: SnapshotLayer['fields']): SnapshotLayer['fields'] {
  if (!fields) return undefined
  const catalog: NonNullable<SnapshotLayer['fields']> = []
  const list = fields as ArrayLike<{ name?: string, alias?: string, type?: string }> & {
    forEach?: (fn: (field: { name?: string, alias?: string, type?: string }) => void) => void
  }
  const push = (field: { name?: string, alias?: string, type?: string }) => {
    if (!field?.name) return
    catalog.push({ name: field.name, alias: field.alias, type: field.type })
  }
  if (typeof list.forEach === 'function') list.forEach(push)
  else Array.from(list).forEach(push)
  return catalog
}

/**
 * Esri field types, in the JavaScript API's and the REST service's spelling,
 * as contract field types. A 64-bit integer is `other`: layerloader's rule,
 * which the website applies to the same service, offers no such statistic.
 */
const CONTRACT_FIELD_TYPES: Record<string, SourceField['type']> = {
  double: 'number',
  single: 'number',
  integer: 'number',
  'small-integer': 'number',
  long: 'number',
  string: 'string',
  date: 'date',
  'date-only': 'date',
  'time-only': 'date',
  'timestamp-offset': 'date',
  esriFieldTypeDouble: 'number',
  esriFieldTypeSingle: 'number',
  esriFieldTypeInteger: 'number',
  esriFieldTypeSmallInteger: 'number',
  esriFieldTypeLong: 'number',
  esriFieldTypeString: 'string',
  esriFieldTypeDate: 'date',
  esriFieldTypeDateOnly: 'date',
  esriFieldTypeTimeOnly: 'date',
  esriFieldTypeTimestampOffset: 'date'
}

/**
 * The layer's field catalog as contract 1.3 source fields, in the layer's
 * order. Object ids, global ids, guids, geometry, blobs, rasters and XML are
 * `other`. Undefined when the layer publishes no fields.
 */
function contractFields (fields: SnapshotLayer['fields']): SourceField[] | undefined {
  const catalog = fieldCatalog(fields)
  if (!catalog) return undefined
  return catalog.map((field) => ({
    name: field.name as string,
    alias: field.alias || (field.name as string),
    type: CONTRACT_FIELD_TYPES[field.type || ''] || 'other'
  }))
}

/** A service folder. Children are the sources. The folder title is the service name. */
function isGroupLayer (layer: SnapshotLayer): boolean {
  if (layer.type === 'group') return true
  // An unloaded group has children and cannot be queried. A feature layer does not.
  if (layer.type) return false
  return Boolean(layer.layers) && typeof layer.queryFeatures !== 'function'
}

/** The avatar marker, basemap tiles, rasters, and service folders are not data sources. */
function isInternalLayer (layer: SnapshotLayer): boolean {
  if (layer.id === AUDIOM_AVATAR_LAYER_ID || layer.listMode === 'hide') return true
  if (layer.isBasemap) return true
  if (isGroupLayer(layer)) return true
  return isRasterLayer(layer)
}

/**
 * Imagery layers expose queryFeatures, then reject it. They are pictures,
 * not features, and must not be listed or queried.
 */
function isRasterLayer (layer: SnapshotLayer): boolean {
  return isRasterLayerType(layer.type || '')
}

function isWideExtent (extent: GeographicExtent): boolean {
  return Math.abs(extent.east - extent.west) > WIDE_SPAN_DEGREES ||
    Math.abs(extent.north - extent.south) > WIDE_SPAN_DEGREES
}

function asRawExtent (value: unknown): SnapshotRawExtent | undefined {
  if (!value || typeof value !== 'object') return undefined
  const extent = value as SnapshotRawExtent
  if (extent.xmin == null || extent.ymin == null || extent.xmax == null || extent.ymax == null) return undefined
  return extent
}

function geographicExtent (raw: SnapshotRawExtent | undefined): GeographicExtent | undefined {
  if (!raw || raw.xmin == null || raw.ymin == null || raw.xmax == null || raw.ymax == null) return undefined
  const wkid = raw.spatialReference?.latestWkid || raw.spatialReference?.wkid
  const mercator = raw.spatialReference?.isWebMercator || isWebMercatorWkid(wkid)
  const geographic = raw.spatialReference?.isWGS84 || wkid === Wkid.Wgs84 || wkid === Wkid.Crs84
  if (mercator) {
    const southwest = webMercatorToLonLat(raw.xmin, raw.ymin)
    const northeast = webMercatorToLonLat(raw.xmax, raw.ymax)
    return {
      west: southwest.longitude,
      south: southwest.latitude,
      east: northeast.longitude,
      north: northeast.latitude
    }
  }
  // A view extent often arrives without a wkid. Degrees stay degrees.
  // State-plane metres (Manassas is 26918) are left unknown so the count
  // still decides, instead of treating feet as a national span.
  if (geographic || (wkid == null && Math.abs(raw.xmin) <= 180 && Math.abs(raw.xmax) <= 180 &&
    Math.abs(raw.ymin) <= 90 && Math.abs(raw.ymax) <= 90)) {
    return { west: raw.xmin, south: raw.ymin, east: raw.xmax, north: raw.ymax }
  }
  return undefined
}

function extentFromQuery (
  result: { extent?: SnapshotRawExtent, xmin?: number, ymin?: number, xmax?: number, ymax?: number } | undefined
): SnapshotRawExtent | undefined {
  if (!result) return undefined
  if (result.xmin != null || result.ymin != null || result.xmax != null || result.ymax != null) return result
  return result.extent
}

async function layerGeographicExtent (layer: SnapshotLayer): Promise<GeographicExtent | undefined> {
  if (layer.definitionExpression && typeof layer.queryExtent === 'function' && typeof layer.createQuery === 'function') {
    try {
      const query = layer.createQuery()
      query.returnGeometry = false
      // A copied view geometry would report Kauai and leave tract 212.03 outside.
      query.geometry = null
      query.spatialRelationship = undefined
      query.outSpatialReference = { wkid: Wkid.Wgs84 }
      const geographic = geographicExtent(extentFromQuery(await layer.queryExtent(query)))
      if (geographic) return geographic
    } catch {
      // The service extent is the fallback. A failed extent query must not
      // become a national download.
    }
  }
  return geographicExtent(layer.fullExtent)
}

function centerOf (extent: GeographicExtent | undefined): { longitude: number, latitude: number } | undefined {
  if (!extent) return undefined
  return {
    longitude: (extent.west + extent.east) / 2,
    latitude: (extent.south + extent.north) / 2
  }
}

function speechNeighborhood (
  indicator: { longitude: number, latitude: number } | undefined,
  stepMeters: number | undefined,
  viewExtent: unknown
): { geometry: SnapshotRawExtent & { type: string }, extent: GeographicExtent } | undefined {
  const center = indicator && Number.isFinite(indicator.longitude) && Number.isFinite(indicator.latitude)
    ? indicator
    : centerOf(geographicExtent(asRawExtent(viewExtent)))
  if (!center) return undefined
  const extent = neighborhoodAround(center, stepMeters)
  return {
    extent,
    geometry: {
      type: 'extent',
      xmin: extent.west,
      ymin: extent.south,
      xmax: extent.east,
      ymax: extent.north,
      spatialReference: { wkid: Wkid.Wgs84 }
    }
  }
}

function coverageOf (layers: readonly SnapshotLayer[]): SpeechCoverage | undefined {
  const neighborhood = layers.find((layer) => layer.queryMode === 'neighborhood' && layer.speechCoverage)
  if (neighborhood?.speechCoverage) return neighborhood.speechCoverage
  if (layers.some((layer) => layer.queryMode === 'view' || layer.queryMode === 'page')) return undefined
  if (layers.some((layer) => layer.queryMode === 'whole')) return 'layer'
  return undefined
}

/** Wait for the layer, then query. A layer that is still loading has no features yet. */
async function queryLayerFeatures (
  layer: SnapshotLayer,
  copy: SnapshotLayer & { features?: SnapshotFeature[] },
  viewExtent?: unknown,
  indicator?: { longitude: number, latitude: number },
  floorFields: readonly string[] = [],
  mapTypes?: readonly SnapshotMapTypeHint[],
  stepMeters?: number
): Promise<void> {
  try {
    if (typeof layer.when === 'function') await withTimeout(layer.when(), 8000)
    else if (typeof layer.load === 'function') await withTimeout(layer.load(), 8000)
  } catch (error) {
    copy.features = []
    // A raster or basemap reference layer (terrain hillshade, for one) can
    // leave its load pending. It holds no features, so a timeout is an
    // expected skip, not a failure that should read as an error.
    const timedOut = error instanceof Error && error.message === LAYER_LOAD_TIMEOUT
    // A picture that never finishes loading is not a data source. Leaving it
    // listed is how World_Hillshade showed up next to the choropleth.
    if (timedOut) copy.listMode = 'hide'
    // eslint-disable-next-line no-console
    if (timedOut) console.warn('Audiom skipped a layer that did not finish loading', copy.title || copy.id)
    // eslint-disable-next-line no-console
    else console.error('Audiom could not load layer', copy.title || copy.id, error)
    return
  }
  // Load can publish fields that were missing when the layer was queued.
  copy.type = layer.type
  copy.geometryType = layer.geometryType
  copy.displayField = layer.displayField
  copy.url = layer.url || copy.url
  copy.popupTemplate = layer.popupTemplate?.title ? { title: layer.popupTemplate.title } : copy.popupTemplate
  copy.fields = fieldCatalog(layer.fields)
  copy.objectIdField = layer.objectIdField
  // The embed clears the published floor clause and draws the floor with a
  // layer-view filter. Keep the clause we copied before that, or the query
  // stays on one floor and the Levels toggle never sees a second ordinal.
  copy.definitionExpression = layer.definitionExpression || copy.definitionExpression
  copy.floorInfo = layer.floorInfo?.field ? { field: layer.floorInfo.field } : copy.floorInfo
  // Load also settles the type. A raster whose type was blank when it was
  // queued is a picture, not a feature source, and must not be queried.
  if (isRasterLayer(layer) || typeof layer.queryFeatures !== 'function' || typeof layer.createQuery !== 'function') {
    copy.features = []
    return
  }
  try {
    // Layers that carry the map's floor field are queried whole. Travel and
    // heatmap keep their own where. A State = 'Hawaii' clause is not a floor.
    // Clearing it reloads national tract tiles, and Esri logs Failed to load tile.
    const indoor = isFloorLayer(copy, floorFields) || isFloorLayer(layer, floorFields) ||
      (hintedIndoor(layer, mapTypes) && Boolean(ownFloorField(layer) || ownFloorField(copy)))
    // A floor clause left on the layer is ANDed with this query. Units and
    // Levels then come back empty, and the legend says 0. Clear it before
    // createQuery copies it. The view filter still draws the selected floor.
    if (indoor && layer.definitionExpression) {
      try { layer.definitionExpression = null } catch { /* where = 1=1 still replaces a copied clause */ }
    }
    // The legend number is the service total, not how many rings survived
    // projection. A floor-filtered queryFeatures can return none while the
    // count is 239. The count does not clear a geographic filter, so it does
    // not reload national tiles.
    // Read the clause before a floor layer clears it. State = 'Hawaii' is an
    // extract. An empty where is not, and neither are the 59 state outlines.
    const filteredExtract = hasExtractFilter(layer)
    copy.serviceFeatureCount = await countServiceFeatures(layer)
    const filteredCount = copy.serviceFeatureCount || 0
    const geographic = await layerGeographicExtent(layer)
    const wide = geographic != null && isWideExtent(geographic)
    // A floor under the cap is the building. A city under the cap is the
    // map. A wide extract is neither, even when its count would fit a city:
    // the US weather zones are 4157 polygons, and the camera at zoom 2 is
    // the continent. Camera extent never chooses those features.
    // A filtered count at or under LOCAL_FILTERED_CAP is still the whole
    // map. Hawaii spans more than two degrees, and treating that as a wide
    // extract published the service total with no tract records. An
    // unfiltered outline does not use that cap: one state is already about
    // 2 MB, so it stays the neighborhood piece under the indicator.
    const localCap = wide ? (filteredExtract ? LOCAL_FILTERED_CAP : 0) : HEATMAP_FEATURE_CAP
    const pageWhole = indoor
      ? filteredCount <= INDOOR_FEATURE_CAP
      : filteredCount > 0 && filteredCount <= localCap
    const neighborhood = !pageWhole && (wide || filteredCount > (indoor ? INDOOR_FEATURE_CAP : HEATMAP_FEATURE_CAP))
      ? speechNeighborhood(indicator, stepMeters, viewExtent)
      : undefined
    const query = layer.createQuery()
    query.returnGeometry = true
    // Every published column, never a guessed one. Event on a Name layer
    // rejects the query, and the step then has nothing to say.
    query.outFields = queryFields(layer, 'all')
    query.where = indoor ? ALL_FEATURES_WHERE : (query.where || ALL_FEATURES_WHERE)
    // Audiom stores longitude and latitude. A web map in Web Mercator
    // otherwise returns meters, which the ENU projection rejects.
    query.outSpatialReference = { wkid: Wkid.Wgs84 }
    if (pageWhole) {
      query.geometry = null
      query.spatialRelationship = undefined
      copy.queryMode = 'whole'
      // The wall needs this extent, not the camera. fullExtent of a filtered
      // census layer is the nation; geographic is the State = 'Hawaii' box.
      if (geographic) copy.loadedExtent = geographic
    } else if (neighborhood) {
      query.geometry = neighborhood.geometry
      query.spatialRelationship = 'intersects'
      copy.queryMode = 'neighborhood'
      copy.speechCoverage = neighborhood.extent
    } else if (wide) {
      // No place to stand yet. The camera is not a substitute: at national
      // zoom it is the extract.
      copy.features = []
      copy.queryMode = 'page'
      return
    } else if (viewExtent) {
      // An unmeasured layer still must not be the first service page.
      query.geometry = viewExtent
      query.spatialRelationship = 'intersects'
      copy.queryMode = 'view'
    } else {
      query.geometry = null
      copy.queryMode = 'page'
    }
    const pageInView = copy.queryMode === 'view'
    const pageNearby = copy.queryMode === 'neighborhood'
    const page = await queryFeaturePages(
      layer,
      query,
      indoor || pageWhole || pageInView || pageNearby,
      pageNearby
        ? NEIGHBORHOOD_FEATURE_CAP
        : pageWhole || pageInView
          ? (indoor ? INDOOR_FEATURE_CAP : HEATMAP_FEATURE_CAP)
          : undefined
    )
    // The tract under the indicator must be in the snapshot or the step says Empty Space.
    // A whole filtered page already contains it. A second point query would
    // look like the layer was not paged whole.
    const standing = pageWhole ? [] : await featuresAtIndicator(layer, indicator)
    const standingKeys = new Set(standing.map(featureKey))
    let placed = await geographicFeatures(layer, mergeFeatures(page, standing))
    // Projection can drop a state outline. The point query already said it is
    // under the indicator, so the step still has to name it.
    const placedKeys = new Set(placed.map(featureKey))
    for (const feature of standing) {
      if (!placedKeys.has(featureKey(feature))) placed.push(feature)
    }
    // A state outline is about 2 MB. Sending it whole drops the source, and
    // the step says Empty Space on every county that has no smaller polygon.
    // The piece inside this neighborhood still contains the avatar.
    if (copy.speechCoverage) {
      placed = clipFeaturesToExtent(placed, copy.speechCoverage, standingKeys, indicator)
    }
    await fillPlaceNames(layer, placed)
    copy.features = placed
    await attachFieldExtents(layer, copy)
    if (!copy.features.length) {
      // eslint-disable-next-line no-console
      console.error('Audiom layer query returned no features', copy.title || copy.id, copy.type)
    }
  } catch (error) {
    // The page failed. The place under the indicator can still be named, or
    // the step says Empty Space for a state that was never stored.
    copy.features = await placesUnderIndicator(layer, indicator, copy.speechCoverage)
    if (copy.serviceFeatureCount == null) copy.serviceFeatureCount = await countServiceFeatures(layer)
    // eslint-disable-next-line no-console
    console.error('Audiom layer query failed', copy.title || copy.id, error)
  }
}

/** The named places under the indicator when the page query did not keep them. */
async function placesUnderIndicator (
  layer: SnapshotLayer,
  indicator: { longitude: number, latitude: number } | undefined,
  extent: GeographicExtent | undefined
): Promise<SnapshotFeature[]> {
  try {
    const standing = await featuresAtIndicator(layer, indicator)
    if (!standing.length) return []
    await fillPlaceNames(layer, standing)
    return extent
      ? clipFeaturesToExtent(standing, extent, new Set(standing.map(featureKey)), indicator)
      : standing
  } catch {
    return []
  }
}

/** A census clause such as State = 'Hawaii'. Not 1=1, and not a layer with no where. */
function hasExtractFilter (layer: SnapshotLayer): boolean {
  if (isExtractWhere(layer.definitionExpression)) return true
  if (typeof layer.createQuery !== 'function') return false
  try {
    return isExtractWhere(layer.createQuery().where)
  } catch {
    return false
  }
}

function isExtractWhere (where: unknown): boolean {
  if (typeof where !== 'string') return false
  const text = where.trim()
  return text !== '' && text !== '1=1' && text !== ALL_FEATURES_WHERE
}

/** Whole-layer count. A cleared floor clause counts the building. A census
 * filter such as State = 'Hawaii' stays, or the national count stalls the tiles.
 * The legend shows this number, not the neighborhood page. */
async function countServiceFeatures (layer: SnapshotLayer): Promise<number | undefined> {
  if (typeof layer.queryFeatureCount !== 'function' || typeof layer.createQuery !== 'function') return undefined
  try {
    const query = layer.createQuery()
    if (!query.where) query.where = ALL_FEATURES_WHERE
    query.geometry = null
    query.spatialRelationship = undefined
    query.returnGeometry = false
    const timeExtent = layer.timeExtent
    if (timeExtent && (timeExtent.start || timeExtent.end)) query.timeExtent = timeExtent
    const result = await layer.queryFeatureCount(query)
    const count = typeof result === 'number' ? result : result?.count
    return typeof count === 'number' && Number.isFinite(count) ? count : undefined
  } catch {
    return undefined
  }
}

/** The plot containing the indicator. A failed point query does not wipe the page. */
async function featuresAtIndicator (
  layer: SnapshotLayer,
  indicator?: { longitude: number, latitude: number }
): Promise<SnapshotFeature[]> {
  if (!indicator || typeof layer.createQuery !== 'function' || typeof layer.queryFeatures !== 'function') return []
  try {
    const query = layer.createQuery()
    if (!query.where) query.where = ALL_FEATURES_WHERE
    query.returnGeometry = true
    query.outFields = nameOutFields(layer)
    query.geometry = {
      type: 'point',
      x: indicator.longitude,
      y: indicator.latitude,
      spatialReference: { wkid: Wkid.Wgs84 }
    }
    query.spatialRelationship = 'intersects'
    query.outSpatialReference = { wkid: Wkid.Wgs84 }
    // Every polygon under the indicator, not the first page of warnings.
    // A county with no weather is still a place, and a state is under that.
    const features: SnapshotFeature[] = []
    let start = 0
    for (;;) {
      query.start = start
      query.num = INDICATOR_PAGE
      const result = await layer.queryFeatures(query)
      const batch = result?.features || []
      features.push(...batch)
      if (!batch.length || (!result?.exceededTransferLimit && batch.length < INDICATOR_PAGE) || start > INDICATOR_PAGE_CAP) break
      start += batch.length
    }
    return features
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('Audiom indicator query failed', layer.title || layer.id, error)
    return []
  }
}

function mergeFeatures (page: SnapshotFeature[], standing: SnapshotFeature[]): SnapshotFeature[] {
  if (!standing.length) return page
  const seen = new Set(page.map(featureKey))
  const extra = standing.filter((feature) => !seen.has(featureKey(feature)))
  return extra.length ? [...page, ...extra] : page
}

function featureKey (feature: SnapshotFeature): string {
  const attributes = feature.attributes || {}
  const id = attributes.OBJECTID ?? attributes.objectid ?? attributes.FID ?? attributes.fid
  return id == null ? JSON.stringify(feature.geometry || {}) : String(id)
}

type ClipPoint = [number, number]

/** Keep the part of a wide outline that covers this neighborhood. */
function clipFeaturesToExtent (
  features: SnapshotFeature[],
  extent: GeographicExtent,
  standing: ReadonlySet<string>,
  indicator?: { longitude: number, latitude: number }
): SnapshotFeature[] {
  const kept: SnapshotFeature[] = []
  for (const feature of features) {
    const rings = feature.geometry?.rings
    const clipped = (rings || [])
      .map((ring) => clipRing(ring.map((point) => [point[0], point[1]] as ClipPoint), extent))
      .filter((ring) => ring.length >= 4)
    const covers = indicator
      ? clipped.some((ring) => pointInRing([indicator.longitude, indicator.latitude], ring))
      : clipped.length > 0
    if (clipped.length && (covers || !standing.has(featureKey(feature)))) {
      kept.push({ ...feature, geometry: { ...feature.geometry, rings: clipped } })
      continue
    }
    // The service said this feature is under the indicator. A ring that did
    // not survive the clip still has to name that place.
    if (!standing.has(featureKey(feature))) continue
    kept.push({ ...feature, geometry: coverageRing(extent) })
  }
  return kept
}

function coverageRing (extent: GeographicExtent): NonNullable<SnapshotFeature['geometry']> {
  return {
    rings: [[
      [extent.west, extent.south],
      [extent.east, extent.south],
      [extent.east, extent.north],
      [extent.west, extent.north],
      [extent.west, extent.south]
    ]]
  }
}

/** The display field, and only columns this layer publishes. */
function nameOutFields (layer: SnapshotLayer): string[] {
  const fields = queryFields(layer, 'names').filter((field) => field !== ALL_FIELDS)
  return fields.length ? fields : [ALL_FIELDS]
}

/**
 * A page can come back without the column the step speaks. Ask for that
 * column by object id and copy it onto the feature before it is named.
 */
async function fillPlaceNames (layer: SnapshotLayer, features: SnapshotFeature[]): Promise<void> {
  if (typeof layer.queryFeatures !== 'function') return
  const oidField = objectIdFieldOf(layer)
  const missing = features.filter((feature) => !placeName(plainAttributes(feature.attributes), layer))
  const ids = missing
    .map((feature) => plainAttributes(feature.attributes)[oidField])
    .filter((id): id is string | number => id != null)
  if (!ids.length) return
  try {
    const result = await layer.queryFeatures({
      objectIds: ids.slice(0, NAME_LOOKUP_CAP),
      outFields: nameOutFields(layer),
      returnGeometry: false
    })
    const byId = new Map<string, Record<string, unknown>>()
    for (const feature of result?.features || []) {
      const attributes = plainAttributes(feature.attributes)
      const id = attributes[oidField]
      if (id != null) byId.set(String(id), attributes)
    }
    for (const feature of missing) {
      const id = plainAttributes(feature.attributes)[oidField]
      const attributes = id == null ? undefined : byId.get(String(id))
      if (!attributes) continue
      feature.attributes = { ...plainAttributes(feature.attributes), ...attributes }
    }
  } catch {
    // The page's own columns still name the feature when this query is refused.
  }
}

function clipRing (ring: ClipPoint[], extent: GeographicExtent): ClipPoint[] {
  const bounds: Array<{ inside: (point: ClipPoint) => boolean, cross: (from: ClipPoint, to: ClipPoint) => ClipPoint }> = [
    {
      inside: (point) => point[0] >= extent.west,
      cross: (from, to) => {
        const t = (extent.west - from[0]) / (to[0] - from[0])
        return [extent.west, from[1] + t * (to[1] - from[1])]
      }
    },
    {
      inside: (point) => point[0] <= extent.east,
      cross: (from, to) => {
        const t = (extent.east - from[0]) / (to[0] - from[0])
        return [extent.east, from[1] + t * (to[1] - from[1])]
      }
    },
    {
      inside: (point) => point[1] >= extent.south,
      cross: (from, to) => {
        const t = (extent.south - from[1]) / (to[1] - from[1])
        return [from[0] + t * (to[0] - from[0]), extent.south]
      }
    },
    {
      inside: (point) => point[1] <= extent.north,
      cross: (from, to) => {
        const t = (extent.north - from[1]) / (to[1] - from[1])
        return [from[0] + t * (to[0] - from[0]), extent.north]
      }
    }
  ]
  let output = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
    ? ring.slice(0, -1)
    : ring.slice()
  for (const edge of bounds) {
    if (!output.length) return []
    const input = output
    output = []
    let previous = input[input.length - 1]
    for (const current of input) {
      const currentInside = edge.inside(current)
      const previousInside = edge.inside(previous)
      if (currentInside) {
        if (!previousInside) output.push(edge.cross(previous, current))
        output.push(current)
      } else if (previousInside) {
        output.push(edge.cross(previous, current))
      }
      previous = current
    }
  }
  if (output.length < 3) return []
  const first = output[0]
  const last = output[output.length - 1]
  if (first[0] !== last[0] || first[1] !== last[1]) output.push([first[0], first[1]])
  return output
}

function eachField (
  fields: SnapshotLayer['fields'],
  visit: (field: { name?: string }) => void
): void {
  if (!fields) return
  // Esri fields are a Collection. for...of misses it; fieldCatalog already
  // reads it with forEach. A missed LEVEL_ID keeps the one-floor query.
  const list = fields as ArrayLike<{ name?: string }> & {
    forEach?: (fn: (field: { name?: string }) => void) => void
  }
  if (typeof list.forEach === 'function') list.forEach(visit)
  else Array.from(list).forEach(visit)
}

function hasField (layer: SnapshotLayer, name: string): boolean {
  const target = name.toUpperCase()
  let found = false
  eachField(layer.fields, (field) => {
    if (field?.name?.toUpperCase() === target) found = true
  })
  return found
}

function expressionFieldNames (expression: string | null | undefined): string[] {
  const names: string[] = []
  const selector = /\b([A-Za-z_][A-Za-z0-9_]*)\s*(?:=|IN)\s*/gi
  const text = expression || ''
  let match = selector.exec(text)
  while (match) {
    names.push(match[1])
    match = selector.exec(text)
  }
  return names
}

/**
 * Page a feature service. Esri sets exceededTransferLimit when the page is
 * not the whole layer. A service that ignores start returns the same page;
 * merging by object id then stops the loop.
 */
async function queryFeaturePages (
  layer: SnapshotLayer,
  query: { num?: number, start?: number, resultOffset?: number },
  pageAll: boolean,
  cap = pageAll ? INDOOR_FEATURE_CAP : FEATURE_LIMIT
): Promise<SnapshotFeature[]> {
  const pageSize = pageAll ? INDOOR_PAGE : FEATURE_LIMIT
  // The service may return 50 rows per request. A 2000-feature heatmap needs
  // more than eight of those pages.
  const pageBudget = pageAll ? Math.ceil(cap / 50) + 1 : 1
  const collected: SnapshotFeature[] = []
  for (let page = 0; collected.length < cap && page < pageBudget; page += 1) {
    query.num = Math.min(pageSize, cap - collected.length)
    query.start = collected.length
    query.resultOffset = collected.length
    const result = await layer.queryFeatures?.(query)
    const features = result?.features || []
    const next = mergeFeatures(collected, features)
    if (!pageAll) return next
    if (!features.length || next.length === collected.length) return next
    const truncated = result?.exceededTransferLimit === true || features.length >= (query.num || pageSize)
    if (!truncated) return next
    collected.splice(0, collected.length, ...next)
  }
  return collected
}

function levelKey (value: unknown): string | undefined {
  if (value == null || value === '') return undefined
  const text = String(value).trim()
  return text ? text.toUpperCase() : undefined
}

function levelNumber (value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return undefined
}

function levelLabel (name: string, ordinal: number): string {
  const trimmed = name.trim()
  if (!trimmed) return `Level ${ordinal}`
  const digit = trimmed.match(/Level\s+(\d+)/i)
  if (digit) return `Level ${digit[1]}`
  if (/Level\s+G\b/i.test(trimmed) || /\bGround\b/i.test(trimmed)) return 'Ground Level'
  return trimmed
}

/** Units carry the map's floor id, not levelOrdinal. The floor catalog layer
 * has the ordinal and the spoken name. The id field is the one the map's own
 * filter uses, not a fixed indoor column.
 */
function stampIndoorLevels (
  layers: Array<SnapshotLayer & { features?: SnapshotFeature[] }>,
  mapTypes?: readonly SnapshotMapTypeHint[]
): void {
  const floorFields = floorFieldsFromSnapshots(layers)
  let stamped = false
  for (const floorField of floorFields) {
    if (stampFloorField(layers, floorField)) stamped = true
  }
  // The embed may have cleared every floor clause before this snapshot was
  // copied. The catalog join still knows which id is a floor.
  if (!stamped) stampFloorCatalog(layers, mapTypes)
}

function stampFloorField (
  layers: Array<SnapshotLayer & { features?: SnapshotFeature[] }>,
  floorField: string
): boolean {
  const catalog = layers.find((layer) => orderFieldOf(layer, floorField))
  const orderField = catalog ? orderFieldOf(catalog, floorField) : undefined
  if (!catalog?.features?.length || !orderField) return false
  const mappings = floorMappings(catalog, floorField, orderField)
  if (!mappings.size) return false
  catalog.floorCatalog = true
  return applyFloorMappings(layers, floorField, mappings)
}

function floorMappings (
  catalog: SnapshotLayer & { features?: SnapshotFeature[] },
  floorField: string,
  orderField: string
): Map<string, { ordinal: number, name: string }> {
  const mappings = new Map<string, { ordinal: number, name: string }>()
  for (const feature of catalog.features || []) {
    const attributes = feature.attributes || {}
    const id = levelKey(attribute(attributes, floorField))
    const ordinal = levelNumber(attribute(attributes, orderField))
    if (!id || ordinal == null || mappings.has(id)) continue
    const raw = [attributes.NAME, attributes.NAME_SHORT, attributes.LEVEL_NAME].find(
      (value) => typeof value === 'string' && value.trim()
    )
    mappings.set(id, {
      ordinal,
      name: levelLabel(typeof raw === 'string' ? raw : '', ordinal)
    })
  }
  return mappings
}

function applyFloorMappings (
  layers: Array<SnapshotLayer & { features?: SnapshotFeature[] }>,
  floorField: string,
  mappings: Map<string, { ordinal: number, name: string }>
): boolean {
  let stamped = false
  for (const layer of layers) {
    for (const feature of layer.features || []) {
      const attributes = feature.attributes
      if (!attributes) continue
      const id = levelKey(attribute(attributes, floorField))
      if (!id) continue
      const mapped = mappings.get(id)
      if (!mapped) continue
      if (levelNumber(attributes.levelOrdinal) == null) attributes.levelOrdinal = mapped.ordinal
      if (levelNumber(attributes.level) == null) attributes.level = mapped.ordinal
      if (typeof attributes.levelName !== 'string' || !attributes.levelName.trim()) {
        attributes.levelName = mapped.name
      }
      stamped = true
    }
  }
  return stamped
}

/** A floor catalog is one row per floor, referenced by another layer. Used
 * when the published floor clause is already gone. Indoor hints only, so a
 * travel join is not turned into a floor list.
 */
function stampFloorCatalog (
  layers: Array<SnapshotLayer & { features?: SnapshotFeature[] }>,
  mapTypes?: readonly SnapshotMapTypeHint[]
): void {
  const indoor = mapTypes?.some((hint) => String(hint.mapType || '').toLowerCase() === 'indoor')
    || layers.some((layer) => Boolean(layer.floorInfo?.field))
  if (!indoor) return
  for (const catalog of layers) {
    const rows = catalog.features || []
    if (rows.length < 2 || rows.length > 50) continue
    const objectId = catalog.objectIdField?.toUpperCase()
    for (const idField of candidateIdFields(catalog, objectId)) {
      const orderField = orderFieldOf(catalog, idField)
      if (!orderField) continue
      const mappings = floorMappings(catalog, idField, orderField)
      if (mappings.size < 2 || mappings.size > 50) continue
      const ordinals = [...mappings.values()].map((item) => item.ordinal)
      if (ordinals.some((ordinal) => Math.abs(ordinal) > 200)) continue
      const referenced = layers.some((layer) =>
        layer !== catalog &&
        (layer.features?.length || 0) > mappings.size &&
        matchingFloorIds(layer, idField, mappings) >= 2
      )
      if (!referenced) continue
      applyFloorMappings(layers, idField, mappings)
      catalog.floorCatalog = true
      if (!catalog.floorInfo?.field) catalog.floorInfo = { field: idField }
      return
    }
  }
}

function candidateIdFields (
  layer: SnapshotLayer & { features?: SnapshotFeature[] },
  objectId?: string
): string[] {
  const names = new Set<string>()
  eachField(layer.fields, (field) => {
    if (field?.name) names.add(field.name)
  })
  for (const feature of layer.features || []) {
    for (const key of Object.keys(feature.attributes || {})) names.add(key)
  }
  const rows = layer.features || []
  return [...names].filter((name) => {
    if (objectId && name.toUpperCase() === objectId) return false
    if (/^(OBJECTID|FID|levelOrdinal|level|levelName)$/i.test(name)) return false
    const values = new Set<string>()
    for (const feature of rows) {
      const id = levelKey(attribute(feature.attributes || {}, name))
      if (!id) return false
      values.add(id)
    }
    return values.size === rows.length
  })
}

function matchingFloorIds (
  layer: SnapshotLayer & { features?: SnapshotFeature[] },
  floorField: string,
  mappings: Map<string, { ordinal: number, name: string }>
): number {
  let matched = 0
  for (const feature of layer.features || []) {
    const id = levelKey(attribute(feature.attributes || {}, floorField))
    if (id && mappings.has(id)) matched += 1
  }
  return matched
}

function attribute (attributes: Record<string, unknown>, field: string): unknown {
  if (field in attributes) return attributes[field]
  const target = field.toUpperCase()
  for (const key of Object.keys(attributes)) {
    if (key.toUpperCase() === target) return attributes[key]
  }
  return undefined
}

function floorFieldsFromSnapshots (layers: readonly SnapshotLayer[]): string[] {
  const fields: string[] = []
  const seen = new Set<string>()
  const add = (field?: string) => {
    if (!field || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(field)) return
    const key = field.toUpperCase()
    if (seen.has(key)) return
    seen.add(key)
    fields.push(field)
  }
  const selectors: string[] = []
  const clauseLayers = new Map<string, { name: string, count: number }>()
  for (const layer of layers) {
    add(layer.floorInfo?.field)
    const named = new Set<string>()
    for (const field of expressionFieldNames(layer.definitionExpression)) {
      selectors.push(field)
      const key = field.toUpperCase()
      if (named.has(key)) continue
      named.add(key)
      const entry = clauseLayers.get(key) || { name: field, count: 0 }
      entry.count += 1
      clauseLayers.set(key, entry)
    }
  }
  // Two layers publishing the same floor clause is the floor field, even
  // before their field collections have loaded. State = 'Hawaii' on both
  // Tract and County is a geographic filter, not a floor. Clearing it makes
  // the snapshot the national layer, which is too large to publish, and the
  // view's feature tiles fail.
  for (const entry of clauseLayers.values()) {
    if (entry.count >= 2 && looksLikeFloorField(entry.name)) add(entry.name)
  }
  for (const field of selectors) {
    if (!looksLikeFloorField(field)) continue
    if (layers.filter((layer) => hasField(layer, field)).length >= 2) add(field)
  }
  return fields
}

/** An indoor Source Configuration. A heatmap filter is not a floor clause. */
function hintedIndoor (layer: SnapshotLayer, hints?: readonly SnapshotMapTypeHint[]): boolean {
  if (!hints?.length) return false
  const hint = hintForLayer(layer, hints)
  const raw = hint?.mapType === 'standard' ? 'travel' : hint?.mapType
  return String(raw || '').toLowerCase() === 'indoor'
}

/** LEVEL_ID and FLOOR_CODE. State and NAME are geographic filters, not floors. */
function looksLikeFloorField (name: string): boolean {
  return /level|floor/i.test(name)
}

/** The floor field this layer's own filter names, once its fields have loaded. */
function ownFloorField (layer: SnapshotLayer): string | undefined {
  if (layer.floorInfo?.field) return layer.floorInfo.field
  for (const name of expressionFieldNames(layer.definitionExpression)) {
    if (!looksLikeFloorField(name) || !hasField(layer, name)) continue
    return name
  }
  return undefined
}

function isFloorLayer (layer: SnapshotLayer, floorFields: readonly string[]): boolean {
  if (floorFields.some((field) => hasField(layer, field))) return true
  const named = new Set(expressionFieldNames(layer.definitionExpression).map((name) => name.toUpperCase()))
  return floorFields.some((field) => named.has(field.toUpperCase()))
}

function orderFieldOf (layer: SnapshotLayer, floorField: string): string | undefined {
  const rows = layer.features || []
  if (!rows.length) return undefined
  const objectId = layer.objectIdField?.toUpperCase()
  const names = new Set<string>()
  eachField(layer.fields, (field) => {
    if (field?.name) names.add(field.name)
  })
  for (const feature of rows) {
    for (const key of Object.keys(feature.attributes || {})) names.add(key)
  }
  let best: { name: string, span: number, min: number } | undefined
  for (const name of names) {
    if (!name || name.toUpperCase() === floorField.toUpperCase()) continue
    if (objectId && name.toUpperCase() === objectId) continue
    const byFloor = new Map<string, number>()
    const used = new Set<number>()
    let ok = true
    for (const feature of rows) {
      const attributes = feature.attributes || {}
      const id = levelKey(attribute(attributes, floorField))
      const ordinal = levelNumber(attribute(attributes, name))
      if (!id || ordinal == null) {
        ok = false
        break
      }
      const previous = byFloor.get(id)
      if (previous != null && previous !== ordinal) {
        ok = false
        break
      }
      byFloor.set(id, ordinal)
    }
    if (!ok || !byFloor.size) continue
    for (const ordinal of byFloor.values()) {
      if (used.has(ordinal)) {
        ok = false
        break
      }
      used.add(ordinal)
    }
    if (!ok) continue
    const nums = [...used]
    const span = Math.max(...nums) - Math.min(...nums)
    const min = Math.min(...nums)
    if (!best || span < best.span || (span === best.span && min < best.min)) {
      best = { name, span, min }
    }
  }
  return best?.name
}

/**
 * Min and max of every numeric field on the service, not the 200-feature page.
 * Class breaks built from the page leave the rest of the layer uncolored.
 */
async function attachFieldExtents (
  layer: SnapshotLayer,
  copy: SnapshotLayer & { features?: SnapshotFeature[] }
): Promise<void> {
  const features = copy.features
  if (!features?.length || typeof layer.createQuery !== 'function' || typeof layer.queryFeatures !== 'function') return
  const fields = numericFields(features)
  if (!fields.length) return
  try {
    const query = layer.createQuery()
    if (!query.where) query.where = ALL_FEATURES_WHERE
    query.returnGeometry = false
    query.outStatistics = fields.flatMap((field) => [
      { onStatisticField: field, outStatisticFieldName: `${field}__min`, statisticType: 'min' },
      { onStatisticField: field, outStatisticFieldName: `${field}__max`, statisticType: 'max' }
    ])
    const result = await layer.queryFeatures(query)
    const stats = result?.features?.[0]?.attributes
    if (!stats) return
    const extents: Record<string, { min: number, max: number }> = {}
    for (const field of fields) {
      const min = Number(stats[`${field}__min`])
      const max = Number(stats[`${field}__max`])
      if (Number.isFinite(min) && Number.isFinite(max)) extents[field] = { min, max }
    }
    if (Object.keys(extents).length) {
      (copy as SnapshotLayer & { fieldExtents?: Record<string, { min: number, max: number }> }).fieldExtents = extents
    }
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('Audiom field extent query failed', copy.title || copy.id, error)
  }
}

function numericFields (features: SnapshotFeature[]): string[] {
  const names = new Set<string>()
  for (const feature of features) {
    for (const [key, value] of Object.entries(feature.attributes || {})) {
      if (key === DEFAULT_OBJECT_ID_FIELD || key === 'objectid' || key === 'FID' || key === 'fid') continue
      const numeric = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN
      if (Number.isFinite(numeric)) names.add(key)
    }
  }
  return [...names]
}

/**
/** Audiom pattern tokens. Unknown tokens fall back to dots, matching Audiom's legend. */
export { PATTERN_TOKENS as AUDIOM_PATTERN_TOKENS, patternToken } from './patternTiles'

function layerHasRules (layer: SnapshotLayer & { features?: SnapshotFeature[] }): boolean {
  const features = layer.features
  if (!features?.length) return false
  return features.some((feature) => {
    const attributes = feature.attributes || {}
    return attributes.fill != null || attributes.stroke != null || attributes['fill-pattern'] != null
  })
}

function layerHasFeatures (layer: SnapshotLayer & { features?: SnapshotFeature[] }): boolean {
  return Boolean(layer.features?.length)
}

function featureRecord (
  dataSourceId: string,
  layerId: string,
  layer: SnapshotLayer,
  feature: SnapshotFeature,
  /** The source has a rules file, which the runtime evaluates on these attributes. */
  hasRules: boolean
): HostRecord | null {
  const geometry = serializeGeometry(layer.geometryType, feature.geometry)
  // A meter ring is not a plot. Audiom would treat it as longitude and the
  // indicator would never be inside it.
  if (!geometry || !geometryIsGeographic(geometry)) return null
  return { ...recordFields(dataSourceId, layerId, layer, feature, hasRules), geometry }
}

/** A record's key and attributes, as the snapshot sends them. */
function recordFields (
  dataSourceId: string,
  layerId: string,
  layer: SnapshotLayer,
  feature: SnapshotFeature,
  hasRules: boolean
): Omit<HostRecord, 'geometry'> {
  const attributes = plainAttributes(feature.attributes)
  feature.attributes = attributes
  const objectId = layer.objectIdField ? attributes[layer.objectIdField] : attributes.OBJECTID ?? attributes.objectid
  const recordId = objectId != null ? String(objectId) : `${layerId}-${recordsFallbackId(feature)}`
  const fieldTypes = new Map((contractFields(layer.fields) || []).map((field) => [field.name, field.type]))
  // A rules file reads the service columns as the service wrote them, so a
  // ruled record keeps every scalar column unconverted.
  const styled: Record<string, StyleValue> = hasRules
    ? { ...styleAttributes(attributes, fieldTypes), ...serviceAttributes(attributes) }
    : styleAttributes(attributes, fieldTypes)
  // A rules file already named the plot, including level suffixes. Do not
  // replace that with the raw popup title. The type-column fallback below is
  // not a rules file.
  const ruled = styled.ruleType != null || styled.ruleName != null
  // Audiom looks up step files by category, then by name. A plain Esri layer
  // has no ruleType, so use its type column. The spoken title is not a file.
  if (styled.ruleType == null) {
    const category = featureCategory(attributes, layer)
    if (category) styled.ruleType = category
  }
  if (!ruled || !styled.name) {
    // The display field is the place. A popup title that did not resolve is
    // the layer name ("US States and Territories:") and must not replace it.
    // A title that does resolve ({OWNER}) is still the plot when no name column exists.
    const label = placeName(attributes, layer) ?? graphicName({ attributes, layer }) ?? featureLabel(attributes, layer)
    if (label) styled.name = label
  }
  // The floor catalog covers every room. The rules file excludes Level, and
  // this layer has no use type, so the step must not say "Levels: Level 1".
  if (layer.floorCatalog) styled.ruleType = 'level'
  return {
    key: { mainDataSourceId: dataSourceId, backingLayerId: layerId, recordId },
    attributes: styled
  }
}

/**
 * Text, boolean and finite number columns as the service sent them. A parcel
 * minstep or maxstep is not an Audiom step bound; styleAttributes renames it.
 */
function serviceAttributes (attributes: Record<string, unknown>): Record<string, StyleValue> {
  const kept: Record<string, StyleValue> = {}
  for (const [key, value] of Object.entries(attributes)) {
    if (key === 'minstep' || key === 'maxstep') continue
    if (value === null) kept[key] = null
    else if (typeof value === 'string' || typeof value === 'boolean') kept[key] = value
    else if (typeof value === 'number' && Number.isFinite(value)) kept[key] = value
  }
  return kept
}

let fallbackSerial = 0
function recordsFallbackId (feature: SnapshotFeature): string {
  const name = featureLabel(feature.attributes || {})
  if (name != null) return name
  fallbackSerial += 1
  return String(fallbackSerial)
}

const NAME_FIELDS = DISPLAY_NAME_FIELDS

/** First human-readable attribute. Does not invent a name from the object id. */
function featureLabel (
  attributes: Record<string, unknown>,
  layer?: SnapshotLayer & { displayField?: string }
): string | null {
  const displayField = layer?.displayField
  const fields = displayField ? [displayField, ...NAME_FIELDS] : NAME_FIELDS
  for (const field of fields) {
    const value = attributes[field]
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (typeof value === 'number' && field !== layer?.objectIdField) return String(value)
  }
  return null
}

/** A short category such as park or road. Skips the column used as the title. */
function featureCategory (
  attributes: Record<string, unknown>,
  layer?: SnapshotLayer & { displayField?: string, typeIdField?: string }
): string | null {
  const fields = layer?.typeIdField
    ? [layer.typeIdField, ...CATEGORY_FIELDS]
    : CATEGORY_FIELDS
  for (const field of fields) {
    if (field === layer?.displayField) continue
    const value = attributes[field]
    if (typeof value !== 'string') continue
    const category = value.trim()
    if (!category || category.length > MAX_CATEGORY_LENGTH || /\s/.test(category)) continue
    return category
  }
  return null
}

type StyleValue = string | number | boolean | null
const STYLE_KEYS = [
  'fill', 'stroke', 'stroke-width', 'fill-pattern', 'fill-opacity',
  'stroke-opacity', 'stroke-dasharray'
]

/**
 * Text Audiom uses to pick a step file: id, then name, then ruleName, then
 * ruleType. A spoken title is not a soundpack file, so the category has to
 * survive the snapshot or every step is silent.
 */
const SOUND_KEYS = [
  'id', 'ruleType', 'ruleName', 'ruleNamePlural', 'soundPriority',
  'shortSoundPath', 'ambientSoundPath', 'interiorAmbientSoundPath', 'introSoundPath',
  'stepSoundPath', 'loopSoundPath', 'shortSound', 'loopSound', 'introSound'
]

/** Floor membership. levelOrdinal is numeric and survives the number copy; the name does not. */
const LEVEL_KEYS = ['levelName', 'passable']

/**
 * Keep rule outputs Audiom already computed, the numeric columns a heatmap
 * quantizes, and the text columns that name and describe a region. Do not
 * invent colors or patterns.
 *
 * A column the layer types as a number is sent as a number even when the
 * service wrote it as text, so the heatmap can quantize it. A column the
 * layer types as text keeps its text: a census GEOID is an identifier, and
 * numbering it made it a statistic. A column the catalog does not type is
 * numbered when its text is a number, as before the catalog was read.
 */
function styleAttributes (
  attributes: Record<string, unknown>,
  fieldTypes: ReadonlyMap<string, SourceField['type']> = new Map()
): Record<string, StyleValue> {
  const kept: Record<string, StyleValue> = {}
  putStyle(kept, 'name', typeof attributes.name === 'string' ? attributes.name : attributes.Name)
  putStyle(kept, 'Name', attributes.Name)
  for (const key of STYLE_KEYS) putStyle(kept, key, attributes[key])
  for (const key of SOUND_KEYS) putStyle(kept, key, attributes[key])
  for (const key of LEVEL_KEYS) putStyle(kept, key, attributes[key])
  for (const [key, value] of Object.entries(attributes)) {
    if (kept[key] != null) continue
    if (typeof value !== 'number' && typeof value !== 'string') continue
    const type = fieldTypes.get(key)
    const numeric = typeof value === 'number'
      ? value
      : value.trim() && (type === undefined || type === 'number')
        ? Number(value)
        : Number.NaN
    // A parcel column is not an Audiom step bound. Copying minstep or
    // maxstep hides the plot, and the step then says Empty Space.
    if (key === 'minstep' || key === 'maxstep') {
      if (Number.isFinite(numeric)) kept[`_${key}`] = numeric
      continue
    }
    if (Number.isFinite(numeric)) kept[key] = numeric
    // Other text is kept. Text in a number column has no value to quantize
    // and is dropped.
    else if (typeof value === 'string' && type !== 'number') kept[key] = value
  }
  return kept
}

function putStyle (kept: Record<string, StyleValue>, name: string, value: unknown): void {
  if (typeof value === 'string') kept[name] = `${value}`
  else if (typeof value === 'number') kept[name] = Number(value)
  else if (typeof value === 'boolean') kept[name] = Boolean(value)
}

type Position = [number, number]

/** The contract's positions are [longitude, latitude]. Esri can add z and m. */
function position (value: number[]): Position {
  return [value[0], value[1]]
}

function serializeGeometry (
  geometryType: string | undefined,
  geometry: SnapshotFeature['geometry']
): RecordGeometry {
  if (!geometry) return null
  const point = pointCoordinates(geometry)
  if ((geometryType === 'point' || geometry.type === 'point') && point) {
    return { type: 'Point', coordinates: position(point) }
  }
  if ((geometryType === 'polyline' || geometry.paths) && geometry.paths?.length) {
    const paths = geometry.paths.filter((path) => path.length > 1).map((path) => path.map(position))
    if (!paths.length) return null
    if (paths.length === 1) return { type: 'LineString', coordinates: paths[0] }
    return { type: 'MultiLineString', coordinates: paths }
  }
  if ((geometryType === 'polygon' || geometry.rings) && geometry.rings?.length) {
    const rings = geometry.rings.filter((ring) => ring.length > 2).map((ring) => ring.map(position))
    if (!rings.length) return null
    return ringsToPolygon(rings)
  }
  return null
}

/**
 * Esri packs every part and hole of a polygon into one `rings` array. Keeping
 * only the first ring dropped every other part, so a tract made of several
 * pieces said Empty Space wherever the indicator was not over the first piece.
 * Outer rings are clockwise; holes are counter-clockwise and nest in the outer
 * ring that contains them. Audiom rewinds the result, so only topology matters.
 */
function ringsToPolygon (rings: Position[][]): RecordGeometry {
  const outers: Position[][][] = []
  const holes: Position[][] = []
  for (const ring of rings) {
    if (ringIsClockwise(ring)) outers.push([ring])
    else holes.push(ring)
  }
  if (!outers.length) {
    // No clockwise ring means the winding is non-standard. Keep every ring as
    // its own part so coverage is never dropped and no step says Empty Space.
    if (rings.length === 1) return { type: 'Polygon', coordinates: [rings[0]] }
    return { type: 'MultiPolygon', coordinates: rings.map((ring) => [ring]) }
  }
  for (const hole of holes) {
    const owner = outers.find((polygon) => pointInRing(hole[0], polygon[0]))
    if (owner) owner.push(hole)
    else outers.push([hole])
  }
  if (outers.length === 1) return { type: 'Polygon', coordinates: outers[0] }
  return { type: 'MultiPolygon', coordinates: outers }
}

/** Shoelace sign. Esri outer rings wind clockwise. */
function ringIsClockwise (ring: number[][]): boolean {
  let total = 0
  for (let i = 0; i < ring.length - 1; i += 1) {
    total += (ring[i + 1][0] - ring[i][0]) * (ring[i + 1][1] + ring[i][1])
  }
  return total >= 0
}

function pointInRing (point: number[], ring: number[][]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const xi = ring[i][0]
    const yi = ring[i][1]
    const xj = ring[j][0]
    const yj = ring[j][1]
    const hit = yi > point[1] !== yj > point[1] &&
      point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi
    if (hit) inside = !inside
  }
  return inside
}

function pointCoordinates (geometry: NonNullable<SnapshotFeature['geometry']>): number[] | null {
  if (typeof geometry.longitude === 'number' && typeof geometry.latitude === 'number') {
    return [geometry.longitude, geometry.latitude]
  }
  if (typeof geometry.x === 'number' && typeof geometry.y === 'number') {
    return [geometry.x, geometry.y]
  }
  return null
}



/** A floor query can ignore outSpatialReference and return Web Mercator meters
 * while the layer still says 4326. Dropping those rings is why Units and Levels
 * count 0. Convert that known CRS; leave any other projected CRS alone.
 */
function shouldTreatAsWebMercator (layer: SnapshotLayer, features: SnapshotFeature[]): boolean {
  const wkid = layer.spatialReference?.latestWkid || layer.spatialReference?.wkid
  if (isWebMercatorWkid(wkid)) return true
  if (wkid && wkid !== Wkid.Wgs84 && wkid !== Wkid.Crs84) return false
  return features.some((feature) => feature.geometry && !featureIsGeographic(feature))
}

function mercatorToLonLat (x: number, y: number): [number, number] {
  const geographic = webMercatorToLonLat(x, y)
  return [geographic.longitude, geographic.latitude]
}

function convertMercatorPosition (position: number[]): number[] {
  const [lon, lat] = mercatorToLonLat(position[0], position[1])
  return position.length > 2 ? [lon, lat, ...position.slice(2)] : [lon, lat]
}

function convertMercatorGeometry (geometry: SnapshotFeature['geometry']): SnapshotFeature['geometry'] {
  if (!geometry) return geometry
  if (typeof geometry.x === 'number' && typeof geometry.y === 'number') {
    const [x, y] = mercatorToLonLat(geometry.x, geometry.y)
    return { ...geometry, x, y }
  }
  return {
    ...geometry,
    paths: geometry.paths?.map((path) => path.map(convertMercatorPosition)),
    rings: geometry.rings?.map((ring) => ring.map(convertMercatorPosition))
  }
}

function asWebMercator (features: SnapshotFeature[]): SnapshotFeature[] {
  return features.map((feature) => (
    !feature.geometry || featureIsGeographic(feature)
      ? feature
      : { ...feature, geometry: convertMercatorGeometry(feature.geometry) }
  ))
}

/**
 * A query can ignore outSpatialReference and return projected meters.
 * Audiom's ENU projection only accepts longitude and latitude. Web Mercator
 * is converted here when the ArcGIS projection module is missing, so a floor
 * layer is not counted as 0.
 */
async function geographicFeatures (
  layer: SnapshotLayer,
  features: SnapshotFeature[]
): Promise<SnapshotFeature[]> {
  if (!features.length || features.every(featureIsGeographic)) return features
  const source = layer.spatialReference
  try {
    const loaded = await loadMapModules(['esri/geometry/projection', 'esri/geometry/SpatialReference'])
    const projection = loaded[0] as {
      load?: () => Promise<unknown>
      project: (geometry: unknown, spatialReference: unknown) => SnapshotFeature['geometry']
    } | undefined
    const SpatialReference = loaded[1] as (new (properties: { wkid: number }) => unknown) | undefined
    if (projection && SpatialReference && source) {
      if (typeof projection.load === 'function') await projection.load()
      const geographic = new SpatialReference({ wkid: Wkid.Wgs84 })
      const projected = features.flatMap((feature) => {
        if (!feature.geometry || featureIsGeographic(feature)) return [feature]
        const next = projection.project({ ...feature.geometry, spatialReference: source }, geographic)
        if (!next || !featureIsGeographic({ geometry: next })) return []
        return [{ ...feature, geometry: next }]
      })
      if (projected.length === features.length) return projected
    }
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('Audiom could not project layer', layer.title || layer.id, error)
  }
  if (!shouldTreatAsWebMercator(layer, features)) return []
  return asWebMercator(features)
}

function featureIsGeographic (feature: SnapshotFeature): boolean {
  const geometry = feature.geometry
  if (!geometry) return true
  const positions = [
    ...(typeof geometry.x === 'number' ? [[geometry.x, geometry.y || 0]] : []),
    ...(geometry.paths || []).flat(),
    ...(geometry.rings || []).flat()
  ]
  return positions.every((position) => Math.abs(position[0]) <= 180 && Math.abs(position[1]) <= 90)
}
/**
 * The query can ignore outSpatialReference. Convert any remaining meter
 * ring here, using the layer's own spatial reference. A ring that is still
 * meters after that is not a plot.
 */
async function projectLoadedFeatures (layers: SnapshotLayer[]): Promise<void> {
  const pending = layers.filter((layer) =>
    layer.features?.some((feature) => feature.geometry && !featureIsGeographic(feature))
  )
  for (const layer of pending) {
    layer.features = await geographicFeatures(layer, layer.features || [])
  }
}


function geometryIsGeographic (geometry: NonNullable<RecordGeometry>): boolean {
  const nested = geometry.coordinates as unknown
  const positions: number[][] = []
  const walk = (value: unknown): void => {
    if (!Array.isArray(value) || !value.length) return
    if (typeof value[0] === 'number') {
      positions.push(value as number[])
      return
    }
    value.forEach(walk)
  }
  walk(nested)
  return positions.length > 0 && positions.every((position) =>
    Math.abs(position[0]) <= 180 && Math.abs(position[1]) <= 90
  )
}

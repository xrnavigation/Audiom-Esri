import { loadArcGISJSAPIModules } from 'jimu-core'
import { AUDIOM_AVATAR_LAYER_ID, AUDIOM_COMPASS_RADIUS } from './chrome'
import { ALL_FEATURES_WHERE, ALL_FIELDS, DISPLAY_NAME_FIELDS, isPlaceName, layerFieldNames, objectIdFieldOf, placeName, plainAttributes, queryFields } from './featureFields'
import { isPaintedRenderer } from './audiomSymbols'
import { Wkid } from './spatialReference'
import type { ReportedAvatar } from './reportedAvatar'

export interface MapSurfaceOptions {
  container: HTMLElement
  existingMap?: unknown
  longitude?: number
  latitude?: number
  zoom?: number
  /** Portal item drawn by this widget. Bundled mode never borrows a Map widget. */
  mapItemId?: string
  portalUrl?: string
  scene?: boolean
}

export interface AvatarGraphicsLayer {
  removeAll?: () => void
  remove?: (graphic: unknown) => void
  add?: (graphic: unknown) => void
  destroy?: () => void
}

export interface MapViewEvent {
  key?: string
  stopPropagation?: () => void
  mapPoint?: { longitude?: number, latitude?: number }
  x?: number
  y?: number
  screenPoint?: { x?: number, y?: number }
}

export interface MapHitGraphic {
  attributes?: Record<string, unknown> & { audiomAvatar?: boolean, audiomLabel?: boolean }
  layer?: {
    id?: string
    title?: string
    geometryType?: string
    displayField?: string
    objectIdField?: string
    popupTemplate?: { title?: string }
    /** Host renderer, or the Audiom renderer that paints patterns and colors. */
    renderer?: { type?: string }
    /** Set only after Audiom replaces the host renderer. Absent on the visual base. */
    __audiomOriginalRenderer?: unknown
    queryFeatures?: (query: unknown) => Promise<{ features?: Array<{ attributes?: Record<string, unknown>, geometry?: { rings?: number[][][] } }> }>
    createQuery?: () => {
      where?: string
      geometry?: unknown
      spatialRelationship?: string
      outFields?: string[]
      returnGeometry?: boolean
      outSpatialReference?: { wkid: number }
      num?: number
      objectIds?: Array<string | number>
    }
    visible?: boolean
    listMode?: string
    isBasemap?: boolean
    type?: string
    definitionExpression?: string | null
    fields?: Array<{ name?: string }>
  }
}

export interface MapViewHit {
  results?: Array<{ graphic?: MapHitGraphic }>
}

/** A map click that is not the avatar. Names are the layer under the pointer. */
export interface FeatureClickPoint {
  longitude: number
  latitude: number
  x?: number
  y?: number
  names?: string[]
  /** Clicked graphic's name, in Audiom's display-field order. */
  name?: string
  /** Clicked graphic's attributes, for the selected statistic value. */
  attributes?: Record<string, unknown>
  /** The layer of the painted graphic the hit found, for the runtime's record of it. */
  layer?: MapHitGraphic['layer']
  /** False when this is the load position, which must not open a tooltip. */
  openPopup?: boolean
}

export interface MapViewHandle {
  remove?: () => void
}

export interface MountedMapView {
  center?: unknown
  destroy?: () => void
  /** Set by the API destroy(), or by Audiom after it tears the view down. */
  destroyed?: boolean
  goTo?: (target: unknown, options?: { duration?: number }) => Promise<unknown>
  toScreen?: (point: unknown) => { x?: number, y?: number } | null
  toMap?: (point: { x: number, y: number }) => { longitude?: number, latitude?: number } | null
  map?: {
    add?: (layer: unknown) => void
    remove?: (layer: unknown) => void
    layers?: { add?: (layer: unknown) => void, remove?: (layer: unknown) => void }
    allLayers?: {
      on?: (eventName: string, handler: () => void) => MapViewHandle
      forEach?: (fn: (layer: NonNullable<MapHitGraphic['layer']>) => void) => void
    }
    when?: () => Promise<unknown>
  }
  navigation?: { browserTouchPanEnabled?: boolean, mouseWheelZoomEnabled?: boolean }
  container?: HTMLElement
  /** Screen margin the view leaves out of its centre: what the runtime's viewer covers. */
  padding?: { top?: number, right?: number, bottom?: number, left?: number }
  ui?: {
    components?: string[]
  }
  /**
   * Click-to-open. Popup.enabled and Popup.autoOpenEnabled are not on this
   * SDK's Popup. popupEnabled is the switch that stops the lazy popup.
   */
  popupEnabled?: boolean
  closePopup?: () => void
  /** Present on a MapView. Audiom turns this off; it does not render it. */
  popup?: {
    visible?: boolean
    close?: () => void
  }
  stationary?: boolean
  /** Drawn extent. Used to decide whether a reported point is on screen. */
  extent?: {
    xmin?: number
    ymin?: number
    xmax?: number
    ymax?: number
    spatialReference?: { wkid?: number, isWGS84?: boolean, isWebMercator?: boolean }
  }
  watch?: (property: string, handler: (value?: unknown) => void) => MapViewHandle
  when?: () => Promise<unknown>
  /** Set by the embed. The widget forwards a non-avatar click here. */
  onFeatureClick?: (point: FeatureClickPoint | null) => void
  on?: (eventName: string, handler: (event: MapViewEvent) => void) => MapViewHandle
  hitTest?: (event: unknown) => Promise<MapViewHit>
  graphics?: { remove?: (graphic: unknown) => void, add?: (graphic: unknown) => void }
  /** Layer-view filter. The floor the map draws is here, not on the layer query. */
  whenLayerView?: (layer: unknown) => Promise<{
    filter?: { where?: string } | null
    visible?: boolean
  } | null | undefined>
}

export interface MountedMapSurface {
  view: MountedMapView
  ownedMap: boolean
  /** Set when this surface is being torn down, before the view is released. */
  destroyed?: boolean
  /** Set by the widget so a center or zoom change can keep this view. */
  mapItemId?: string
  portalUrl?: string
  scene?: boolean
  existingMap?: unknown
  avatarLayer?: AvatarGraphicsLayer
  avatar?: unknown
  keyHandle?: MapViewHandle
  clickHandle?: MapViewHandle
  onIndicatorClick?: () => void
  /** A map click that is not the avatar. Null closes Audiom's popup. */
  onFeatureClick?: (point: FeatureClickPoint | null) => void
  /**
   * A whole-loaded map has been framed on its data extent. A saved camera,
   * such as the Kauai viewpoint, must not pull that frame back.
   */
  fittedToData?: boolean
  /** True while that frame is being applied, so avatar-follow does not interrupt it. */
  holdFollow?: boolean
}

export interface MapModules {
  Map: new (properties: {
    basemap?: string
    portalItem?: { id: string, portal?: { url?: string } }
  }) => unknown
  MapView: new (properties: {
    container: HTMLElement
    map: unknown
    center?: [number, number]
    zoom?: number
    popupEnabled?: boolean
  }) => MountedMapSurface['view']
  Portal?: new (properties: { url: string }) => { url?: string }
  PortalItem?: new (properties: { id: string, portal: { url?: string } }) => { id: string, portal: { url?: string } }
}
export interface AvatarModules {
  Graphic: new (properties: unknown) => unknown
  Point: new (properties: unknown) => unknown
  GraphicsLayer: new (properties?: unknown) => AvatarGraphicsLayer
}

type ModuleLoader = (modules: string[]) => Promise<unknown[]>

async function loadArcGisModules (modules: string[]): Promise<unknown[]> {
  const loaded = await loadArcGISJSAPIModules(modules)
  return loaded as MapModules[]
}

let moduleLoader: ModuleLoader = loadArcGisModules
let pointConstructor: Promise<AvatarModules['Point']> | null = null

/** The loader used by the map and by feature projection. */
export function loadMapModules (modules: string[]): Promise<unknown[]> {
  return moduleLoader(modules)
}

/**
 * One import for every projection. SystemJS enumerates window on each
 * import, including a module it has already loaded.
 */
function loadPointConstructor (): Promise<AvatarModules['Point']> {
  if (!pointConstructor) {
    pointConstructor = moduleLoader([
      'esri/Graphic',
      'esri/geometry/Point'
    ]).then((loaded) => {
      const Point = loaded[1] as AvatarModules['Point'] | undefined
      if (!Point) throw new Error('Esri point module did not load')
      return Point
    }).catch((error: unknown) => {
      pointConstructor = null
      throw error
    })
  }
  return pointConstructor
}

/** Tests replace the ArcGIS loader so jsdom never constructs a WebGL view. */
export function setMapModuleLoader (loader: ModuleLoader | null): void {
  moduleLoader = loader || loadArcGisModules
  pointConstructor = null
}

type SurfaceHost = HTMLElement & { __audiomSurface?: MountedMapSurface }

/** The view mounted into this node. Esri replaces the node's children, so the surface lives on the node. */
export function readMountedSurface (node: HTMLElement | null | undefined): MountedMapSurface | null {
  return (node as SurfaceHost | null | undefined)?.__audiomSurface ?? null
}

export function writeMountedSurface (node: HTMLElement, surface: MountedMapSurface | null): void {
  const host = node as SurfaceHost
  if (surface) host.__audiomSurface = surface
  else delete host.__audiomSurface
}

/**
 * Draws an Esri view in the widget. A portal item becomes this widget's
 * own web map or web scene. An existing map is reused only when one is
 * already owned here. Otherwise a 2D streets map is created in this container.
 */
export async function mountEsriMap (options: MapSurfaceOptions): Promise<MountedMapSurface> {
  const scene = Boolean(options.scene && options.mapItemId)
  const modules = scene
    ? ['esri/WebScene', 'esri/views/SceneView', 'esri/portal/Portal', 'esri/portal/PortalItem']
    : options.mapItemId
      ? ['esri/WebMap', 'esri/views/MapView', 'esri/portal/Portal', 'esri/portal/PortalItem']
      : ['esri/Map', 'esri/views/MapView']
  const loaded = await moduleLoader(modules)
  // loadArcGISJSAPIModules resolves bare constructors in request order, not
  // objects keyed by name. Index the array; do not read a `.Map` property.
  const MapCtor = loaded[0] as MapModules['Map'] | undefined
  const ViewCtor = loaded[1] as MapModules['MapView'] | undefined
  if (!MapCtor || !ViewCtor) throw new Error('Esri map modules did not load')
  const ownedMap = !options.existingMap
  const portalItem = options.mapItemId
    ? await portalItemFor(loaded, options.mapItemId, options.portalUrl)
    : undefined
  const map = options.existingMap || (portalItem
    ? new MapCtor({ portalItem })
    : new MapCtor({ basemap: 'streets-vector' }))
  // Omitting center and zoom lets a WebMap use its own initial viewpoint.
  // Passing the previous item's camera here is what kept the old center
  // and bounding box after Select data.
  const viewOptions: {
    container: HTMLElement
    map: unknown
    center?: [number, number]
    zoom?: number
    popupEnabled: boolean
  } = {
    container: options.container,
    map,
    popupEnabled: false
  }
  if (options.longitude != null && options.latitude != null) {
    viewOptions.center = [options.longitude, options.latitude]
  }
  if (options.zoom != null) viewOptions.zoom = options.zoom
  const view = new ViewCtor(viewOptions)
  // WebMap.load starts in the constructor. Destroying the view before it
  // settles aborts the item request. Wait here so a replaced mount does not
  // leave that rejection unhandled.
  const loading = map as { load?: () => Promise<unknown>, when?: () => Promise<unknown> }
  const ready = loading.when || loading.load
  if (typeof ready === 'function') {
    try {
      await ready.call(loading)
    } catch (error) {
      const aborted = error instanceof Error && error.name === 'AbortError'
      if (!aborted) {
        console.error('Audiom web map failed to load', options.mapItemId || '', error)
      }
    }
  }
  // Hiding Esri's +/- must not abort the map. Audiom still mounts if this throws.
  try {
    hideNativeZoom(view)
  } catch (error) {
    console.error('Audiom could not hide Esri zoom', error)
  }
  // The constructor flag is not enough if a later owner turns the popup back
  // on. Audiom's content replaces it either way.
  try {
    disableNativePopup(view)
  } catch (error) {
    console.error('Audiom could not disable the Esri popup', error)
  }
  const surface: MountedMapSurface = { view, ownedMap }
  await attachAvatarLayer(surface)
  disableArrowKeyMapPan(surface)
  attachIndicatorClick(surface)
  return surface
}

/**
 * A plain `{ url }` is not an Esri Portal. Without a Portal instance the
 * item request uses the Experience Builder app portal and fails CONT_0001.
 */
async function portalItemFor (
  loaded: unknown[],
  itemId: string,
  portalUrl: string | undefined
): Promise<{ id: string, portal?: { url?: string } }> {
  const Portal = loaded[2] as MapModules['Portal']
  const PortalItem = loaded[3] as MapModules['PortalItem']
  if (!portalUrl || !Portal || !PortalItem) return { id: itemId }
  const portal = new Portal({ url: portalUrl })
  if (typeof (portal as { load?: () => Promise<unknown> }).load === 'function') {
    await (portal as { load: () => Promise<unknown> }).load()
  }
  return new PortalItem({ id: itemId, portal })
}

/** Audiom's marker lives on its own layer. Shared view graphics are never cleared. */
async function attachAvatarLayer (surface: MountedMapSurface): Promise<void> {
  const loaded = await moduleLoader(['esri/layers/GraphicsLayer'])
  const GraphicsLayer = loaded[0] as AvatarModules['GraphicsLayer'] | undefined
  if (!GraphicsLayer) return
  const layer = new GraphicsLayer({
    id: AUDIOM_AVATAR_LAYER_ID,
    listMode: 'hide',
    legendEnabled: false,
    title: 'Audiom avatar'
  })
  const map = surface.view.map
  if (map?.layers?.add) map.layers.add(layer)
  else if (map?.add) map.add(layer)
  else return
  surface.avatarLayer = layer
}

/**
 * Esri adds zoom by default. Audiom's own controls (the embed cluster) replace
 * it. Those are toggled with showMapControls, not by putting Esri's widget back.
 */
export function hideNativeZoom (view: MountedMapView): void {
  const ui = view.ui
  if (ui) {
    // Setting components is how Experience Builder drops default widgets.
    // remove() is not used: a missing component throws and aborts the map.
    ui.components = (ui.components ?? ['attribution', 'zoom', 'navigation-toggle'])
      .filter((name) => name !== 'zoom' && name !== 'navigation-toggle')
  }
  const root = view.container
  if (!root?.appendChild) return
  const styleId = 'audiom-hide-esri-zoom'
  if (root.querySelector?.(`#${styleId}`)) return
  const style = document.createElement('style')
  style.id = styleId
  style.textContent = '.esri-zoom, .esri-navigation-toggle { display: none !important; }'
  root.appendChild(style)
}

/**
 * Audiom owns feature content on this view. The Esri popup stays off so a
 * click cannot open a second, field-based popup Audiom cannot announce or
 * style. A missing popup API must not abort the map.
 */
export function disableNativePopup (view: MountedMapView): void {
  view.popupEnabled = false
  const popup = view.popup
  if (!popup?.visible) return
  try {
    if (view.closePopup) view.closePopup()
    else popup.close?.()
  } catch {
    // Already closed, or this view has no popup widget.
  }
}

/** Arrow keys move the Audiom avatar, not the map camera. */
export function disableArrowKeyMapPan (surface: MountedMapSurface): void {
  const view = surface.view
  surface.keyHandle = view.on?.('key-down', (event) => {
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown' || event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.stopPropagation?.()
    }
  })
}



/**
 * The name Audiom would show for one hit graphic. Same fields as the
 * snapshot label: the layer display field, then name, title, and label.
 * An object id is not a name.
 */
function isAudiomChrome (graphic: { attributes?: { audiomAvatar?: boolean, audiomLabel?: boolean } } | null | undefined): boolean {
  return Boolean(graphic?.attributes?.audiomAvatar || graphic?.attributes?.audiomLabel)
}

export function hitFeatureName (graphic: MapHitGraphic | null | undefined): string | null {
  if (!graphic || isAudiomChrome(graphic)) return null
  const attributes = graphic.attributes || {}
  const displayField = graphic.layer?.displayField
  const fields = displayField ? [displayField, ...DISPLAY_NAME_FIELDS] : DISPLAY_NAME_FIELDS
  for (const field of fields) {
    const value = attributes[field]
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (typeof value === 'number' && field !== graphic.layer?.objectIdField) return String(value)
  }
  // A drawn layer with no name field still has a title. An object id is not a name.
  const title = graphic.layer?.title
  return title && title.trim() ? title.trim() : null
}

/** Names of the layer features under a click, skipping the avatar marker. */
export function hitFeatureNames (hit: MapViewHit | null | undefined): string[] {
  const names: string[] = []
  const seen = new Set<string>()
  for (const result of hit?.results || []) {
    const name = hitFeatureName(result.graphic)
    if (!name || seen.has(name)) continue
    seen.add(name)
    names.push(name)
  }
  return names
}

/** The clicked graphic's name and attributes: the topmost non-avatar hit. */
export function hitFeatureData (hit: MapViewHit | null | undefined): { name: string | null, attributes: Record<string, unknown> | null } {
  for (const result of hit?.results || []) {
    const graphic = result.graphic
    if (!graphic || isAudiomChrome(graphic)) continue
    return { name: graphicName(graphic), attributes: graphic.attributes ?? null }
  }
  return { name: null, attributes: null }
}

/**
 * A popup belongs only on a feature Audiom actually painted. The visual base
 * layer keeps the host renderer, so a click there must not open one. A
 * class-breaks or unique-value renderer is Audiom's color or pattern paint.
 * A host heatmap is already a rendered surface and is included.
 */
export function graphicIsRendered (graphic: MapHitGraphic | null | undefined): boolean {
  if (!graphic || isAudiomChrome(graphic)) return false
  const layer = graphic.layer
  if (!layer) return false
  if (layer.__audiomOriginalRenderer !== undefined) return true
  return isPaintedRenderer(layer.renderer?.type)
}

/** Topmost non-avatar graphic that Audiom painted. Null on the visual base. */
export function renderedGraphic (hit: MapViewHit | null | undefined): MapHitGraphic | null {
  for (const result of hit?.results || []) {
    const graphic = result.graphic
    if (graphicIsRendered(graphic)) return graphic ?? null
  }
  return null
}

/**
 * The plot's own name from its attributes: a {field} popup title, then the
 * display/name fields, then owner/name-like string columns in priority order,
 * then any string column. The layer title is never used — that names the layer.
 */
export function graphicName (graphic: MapHitGraphic | null | undefined): string | null {
  if (!graphic) return null
  const attributes = plainAttributes(graphic.attributes)
  const named = placeName(attributes, graphic.layer)
  if (named) return named
  const title = resolvePopupTitle({ ...graphic, attributes })
  if (title) return title
  const layer = graphic.layer
  const direct = [layer?.displayField, ...DISPLAY_NAME_FIELDS]
  for (const field of direct) {
    if (!field) continue
    const value = attributes[field]
    if (typeof value === 'string' && isPlaceName(value, layer)) return value.trim()
  }
  const exclude = new Set([layer?.objectIdField, 'OBJECTID', 'FID', 'OID', 'GlobalID', 'GLOBALID'].filter(Boolean) as string[])
  const keys = Object.keys(attributes)
  const stringKey = (pattern: RegExp): string | undefined =>
    keys.find((key) => !exclude.has(key) && pattern.test(key) &&
      typeof attributes[key] === 'string' && (attributes[key] as string).trim())
  // Owner and name first, address last: the plot's label, not a street.
  const ordered = [/owner/i, /name/i, /label|title/i, /parcel|plot|site|place/i, /tract|block|geoid|zone|ward|district|county|city|town|region|watershed|huc|unit/i, /addr/i]
  for (const pattern of ordered) {
    const key = stringKey(pattern)
    const text = key ? String(attributes[key]).trim() : ''
    if (text && isPlaceName(text, layer)) return text
  }
  const firstString = keys.find((key) =>
    !exclude.has(key) && typeof attributes[key] === 'string' &&
    (attributes[key] as string).trim() && !/^(fill|stroke|audiom)/i.test(key)
  )
  if (firstString) {
    const text = String(attributes[firstString]).trim()
    if (isPlaceName(text, layer)) return text
  }
  return null
}

/**
 * The layer popup title with {field} placeholders filled from the graphic.
 * This is the plot name the native Esri popup showed. A static title names the
 * layer, and an Arcade title leaves braces; both are rejected.
 */
export function resolvePopupTitle (graphic: MapHitGraphic | null | undefined): string | null {
  const title = graphic?.layer?.popupTemplate?.title
  if (typeof title !== 'string' || !graphic) return null
  if (!title.includes('{')) return null
  const attributes = graphic.attributes || {}
  const resolved = title.replace(/\{([^}]+)\}/g, (_match, token) => {
    const value = attributes[String(token).trim()]
    return value == null ? '' : String(value)
  }).trim()
  if (!resolved || resolved.includes('{')) return null
  // An empty field leaves "US States and Territories:" — that is not a state.
  const stripped = withoutLayerPrefix(resolved, graphic.layer?.title)
  return stripped && isPlaceName(stripped, graphic.layer) ? stripped : null
}

function withoutLayerPrefix (title: string, layerTitle?: string): string {
  const prefix = layerTitle?.trim()
  if (!prefix) return title
  const lead = `${prefix}:`
  if (title.length <= lead.length) return ''
  if (title.slice(0, lead.length).toLowerCase() !== lead.toLowerCase()) return title
  return title.slice(lead.length).trim()
}

function useTypeOf (attributes?: Record<string, unknown> | null): string {
  const value = attributes?.USE_TYPE ?? attributes?.use_type
  return typeof value === 'string' ? value.trim() : ''
}

function isRoomUse (use: string): boolean {
  return Boolean(use) && use.toLowerCase() !== 'level'
}

function isLevelUse (use: string): boolean {
  return use.toLowerCase() === 'level'
}

/**
 * The place under the pointer. Indoor floors are painted on top and their
 * popup is "Levels: Level 1", so a use type other than Level wins. A heatmap
 * parcel has no use type; the painted graphic is still the place. Returning
 * null there is what made every Manassas step say Empty Space.
 */
export async function roomUnderHit (
  hit: MapViewHit | null | undefined
): Promise<HitDetails | null> {
  const graphics = (hit?.results || [])
    .map((result) => result.graphic)
    .filter((graphic): graphic is MapHitGraphic => Boolean(graphic) && !isAudiomChrome(graphic))
  // One painted graphic. Querying every hit in order waited on the feature
  // service before the tooltip could leave the previous plot.
  const place = graphics.find((graphic) => isRoomUse(useTypeOf(graphic.attributes))) ??
    graphics.find((graphic) => graphicIsRendered(graphic) && !isLevelUse(useTypeOf(graphic.attributes)))
  if (!place) return null
  return { ...await featureDetails(place), layer: place.layer }
}

/** The painted graphic a hit found: its name, attributes and layer. */
export interface HitDetails {
  name: string | null
  attributes: Record<string, unknown> | null
  layer?: MapHitGraphic['layer']
}

/**
 * Full attributes for the clicked graphic. A choropleth layer often fetches
 * only the rendered statistic, so the name column needs a query by object id.
 */
export async function featureDetails (graphic: MapHitGraphic | null | undefined): Promise<{ name: string | null, attributes: Record<string, unknown> | null }> {
  if (!graphic) return { name: null, attributes: null }
  let attributes = graphic.attributes ?? null
  const named = graphicName(graphic)
  // The hit already has the plot name. A query is only for the hidden column.
  if (named) return { name: named, attributes }
  const layer = graphic.layer
  const oidField = layer?.objectIdField
  const oid = oidField && attributes ? attributes[oidField] : undefined
  if (typeof layer?.queryFeatures === 'function' && oid != null) {
    try {
      const result = await layer.queryFeatures({
        objectIds: [oid],
        outFields: queryFields(layer, 'all'),
        returnGeometry: false
      })
      const queried = result?.features?.[0]?.attributes
      if (queried) attributes = queried
    } catch {
      // Keep the hit-test attributes when the layer does not allow a query.
    }
  }
  return { name: graphicName({ ...graphic, attributes: attributes ?? undefined }), attributes }
}

/** One page of features under a click. Enough to name the layers, not a download. */
const NAMES_AT_POINT_LIMIT = 8

/** Fields a place name is read from. Only columns this layer publishes. */
function nameFields (layer?: MapHitGraphic['layer']): string[] {
  return queryFields(layer, 'names')
}

function ringArea (rings: number[][][] | undefined): number {
  let area = 0
  for (const ring of rings || []) {
    if (ring.length < 3) continue
    let twice = 0
    for (let index = 0; index < ring.length; index += 1) {
      const [x1, y1] = ring[index]
      const [x2, y2] = ring[(index + 1) % ring.length]
      twice += x1 * y2 - x2 * y1
    }
    area += Math.abs(twice) / 2
  }
  return area
}

function isDataLayer (layer: NonNullable<MapHitGraphic['layer']>): boolean {
  if (layer.visible === false || layer.listMode === 'hide' || layer.isBasemap) return false
  if (placeHidden?.(layer)) return false
  if (layer.id === AUDIOM_AVATAR_LAYER_ID) return false
  if (layer.type && layer.type !== 'feature') return false
  return typeof layer.queryFeatures === 'function' && typeof layer.createQuery === 'function'
}

type PlaceLayer = NonNullable<MapHitGraphic['layer']>
type PlaceWhere = (view: MountedMapView, layer: PlaceLayer) => Promise<string | null>

/**
 * Rule outputs for the features under the point, null where the rules exclude
 * the feature or no rule matches. A null return means this layer has no rules
 * file, so the display field is still the place.
 */
type PlaceRules = (
  layer: PlaceLayer,
  rows: Array<Record<string, unknown>>
) => Promise<Array<Record<string, unknown> | null> | null>

/** Legend eye and the floor the view is drawing. The widget binds these. */
let placeWhere: PlaceWhere | null = null
let placeHidden: ((layer: PlaceLayer) => boolean) | null = null
let placeRules: PlaceRules | null = null

export function bindVisiblePlaces (where: PlaceWhere | null, hidden: ((layer: PlaceLayer) => boolean) | null = null): void {
  placeWhere = where
  placeHidden = hidden
}

/** The embed drops a feature the rules exclude and a feature no rule names. */
export function bindPlaceRules (rules: PlaceRules | null): void {
  placeRules = rules
}

function andWhere (base: string | undefined, extra: string | null): string {
  const right = extra?.trim()
  if (!right || right === '1=1') return base?.trim() || ALL_FEATURES_WHERE
  const left = base?.trim()
  if (!left || left === '1=1') return right
  return `(${left}) AND (${right})`
}

function fieldValue (attributes: Record<string, unknown>, field: string): unknown {
  if (field in attributes) return attributes[field]
  const target = field.toUpperCase()
  for (const key of Object.keys(attributes)) {
    if (key.toUpperCase() === target) return attributes[key]
  }
  return undefined
}

function unquoteLiteral (literal: string): string {
  const text = literal.trim()
  if (text.startsWith("'") && text.endsWith("'")) return text.slice(1, -1).replace(/''/g, "'")
  return text
}

/** True when the feature's own floor value is not one the where still draws. */
function outsideDrawnWhere (
  attributes: Record<string, unknown> | null | undefined,
  where: string | null
): boolean {
  if (!attributes || !where || where === '1=1' || where === '1=0') return false
  const clauses = where.split(/\s+AND\s+/i)
  for (const clause of clauses) {
    const text = clause.trim().replace(/^\(+|\)+$/g, '')
    const equal = text.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*('(?:''|[^'])*'|-?\d+(?:\.\d+)?)$/)
    const list = text.match(/^([A-Za-z_][A-Za-z0-9_]*)\s+IN\s*\(([^)]*)\)$/i)
    const field = equal?.[1] || list?.[1]
    if (!field) continue
    const raw = fieldValue(attributes, field)
    if (raw == null || String(raw).trim() === '') continue
    const value = String(raw).trim()
    const allowed = equal
      ? [unquoteLiteral(equal[2])]
      : (list?.[2] || '').split(',').map(unquoteLiteral).filter(Boolean)
    if (!allowed.includes(value)) return true
  }
  return false
}

function fieldsInWhere (where: string): string[] {
  const names: string[] = []
  for (const clause of where.split(/\s+AND\s+/i)) {
    const match = clause.match(/([A-Za-z_][A-Za-z0-9_]*)\s*(?:=|IN\s*\()/i)
    if (match && !names.includes(match[1])) names.push(match[1])
  }
  return names
}

async function viewFilterWhere (view: MountedMapView, layer: PlaceLayer): Promise<string | null> {
  if (typeof view.whenLayerView !== 'function') return null
  try {
    const layerView = await view.whenLayerView(layer)
    if (!layerView) return null
    if (layerView.visible === false) return '1=0'
    const where = layerView.filter?.where
    return typeof where === 'string' && where.trim() ? where.trim() : null
  } catch {
    return null
  }
}

/**
 * One place name per visible layer under the point, largest first.
 * The hit graphic often has only the painted field, so each layer is queried
 * for its display field. A hidden layer is skipped: its eye is off. A floor
 * the view is not drawing is skipped too. That filter is on the layer view,
 * so a layer query has to copy it or every stacked floor is named.
 */
export async function namesAtPoint (
  view: MountedMapView | null | undefined,
  longitude: number,
  latitude: number
): Promise<string[]> {
  const layers: Array<NonNullable<MapHitGraphic['layer']>> = []
  view?.map?.allLayers?.forEach?.((layer) => {
    if (isDataLayer(layer)) layers.push(layer)
  })
  const found: Array<{ name: string, area: number }> = []
  const seen = new Set<string>()
  for (const layer of layers) {
    try {
      const query = layer.createQuery?.()
      if (!query || typeof layer.queryFeatures !== 'function') continue
      let drawn: string | null = null
      if (view) {
        try {
          drawn = placeWhere ? await placeWhere(view, layer) : await viewFilterWhere(view, layer)
        } catch {
          drawn = await viewFilterWhere(view, layer)
        }
      }
      // 1=0 is a hidden layer or a layer view that is not drawn.
      if (drawn === '1=0') continue
      if (!query.where) query.where = layer.definitionExpression || ALL_FEATURES_WHERE
      query.where = andWhere(query.where, drawn)
      query.geometry = {
        type: 'point',
        x: longitude,
        y: latitude,
        spatialReference: { wkid: Wkid.Wgs84 }
      }
      query.spatialRelationship = 'intersects'
      // Rules read USE_TYPE. Name columns alone make every indoor feature miss
      // and the step would say nothing, or the floor catalog would still be named.
      query.outFields = placeRules ? queryFields(layer, 'all') : nameFields(layer)
      if (drawn && query.outFields && !query.outFields.includes(ALL_FIELDS)) {
        const known = layerFieldNames(layer)
        for (const field of fieldsInWhere(drawn)) {
          if (query.outFields.includes(field)) continue
          if (known.size > 0 && ![...known].some((name) => name.toUpperCase() === field.toUpperCase())) continue
          query.outFields.push(field)
        }
      }
      query.returnGeometry = true
      query.outSpatialReference = { wkid: Wkid.Wgs84 }
      query.num = NAMES_AT_POINT_LIMIT
      let result: { features?: Array<{ attributes?: Record<string, unknown>, geometry?: { rings?: number[][][] } }> } | undefined
      let rulesApply = Boolean(placeRules)
      try {
        result = await layer.queryFeatures(query)
      } catch {
        // A catalog that names a column the service rejects must not hide
        // the state. The display field alone is the place. Those columns are
        // not enough to apply the rules file, so this retry does not.
        rulesApply = false
        const displayOnly = [layer.displayField, layer.objectIdField].filter((field): field is string => Boolean(field))
        if (!displayOnly.length || displayOnly.join('\u0000') === (query.outFields || []).join('\u0000')) continue
        query.outFields = displayOnly
        result = await layer.queryFeatures(query)
      }
      const candidates: Array<{ attributes: Record<string, unknown>, area: number }> = []
      for (const feature of result?.features || []) {
        const attributes = plainAttributes(feature.attributes)
        if (outsideDrawnWhere(attributes, drawn)) continue
        candidates.push({ attributes, area: ringArea(feature.geometry?.rings) })
      }
      let outputs: Array<Record<string, unknown> | null> | null = null
      if (rulesApply && placeRules && candidates.length) {
        try {
          outputs = await placeRules(layer, candidates.map((item) => item.attributes))
        } catch {
          // The rules file could not be read. The display field is still a place.
          outputs = null
        }
      }
      for (let index = 0; index < candidates.length; index += 1) {
        const output = outputs?.[index]
        // Null is a feature the rules exclude, or one no rule matches. The
        // floor catalog is the second: the embed does not say "and Level 1".
        if (outputs && !output) continue
        const attributes = output ? { ...candidates[index].attributes, ...output } : candidates[index].attributes
        const ruled = typeof output?.name === 'string' ? output.name.trim() : ''
        let name = ruled && isPlaceName(ruled, layer) ? ruled : placeName(attributes, layer)
        if (!name && attributes[objectIdFieldOf(layer)] != null) {
          const details = await featureDetails({ attributes, layer })
          name = details.name
        }
        if (!name || seen.has(name)) continue
        seen.add(name)
        found.push({ name, area: candidates[index].area })
      }
    } catch {
      // A layer that cannot be queried is not a place under the indicator.
    }
  }
  found.sort((left, right) => right.area - left.area)
  return found.map((item) => item.name)
}

/** Clicking Audiom's indicator selects it. Any other click opens Audiom content. */
function attachIndicatorClick (surface: MountedMapSurface): void {
  const view = surface.view
  surface.clickHandle = view.on?.('click', (event) => {
    const point = event.mapPoint
    const graphic = surface.avatar as { geometry?: { longitude?: number, latitude?: number }, attributes?: { audiomAvatar?: boolean } } | undefined
    const near = point && graphic?.attributes?.audiomAvatar && graphic.geometry &&
      Math.abs((point.longitude ?? 0) - (graphic.geometry.longitude ?? 0)) < 0.02 &&
      Math.abs((point.latitude ?? 0) - (graphic.geometry.latitude ?? 0)) < 0.02
    // The DOM onClick opens the feature popup with full attributes. Here we
    // only select the avatar and keep the native Esri popup from opening.
    const finish = (avatarHit: boolean) => {
      if (avatarHit) {
        surface.onIndicatorClick?.()
        return
      }
      event.stopPropagation?.()
      disableNativePopup(view)
    }
    if (!view.hitTest) {
      finish(Boolean(near))
      return
    }
    void view.hitTest(event).then((hit) => {
      const selected = hit.results?.some((result) => result.graphic?.attributes?.audiomAvatar)
      finish(Boolean(selected || near))
    }).catch(() => {
      finish(Boolean(near))
    })
  })
}

/**
 * Records the position Audiom reported. The visible indicator is the DOM
 * compass. A second graphic would draw a duplicate icon.
 */
export async function showAvatar (
  surface: MountedMapSurface | null,
  position: ReportedAvatar | null
): Promise<void> {
  if (!surface || !position) return
  surface.avatar = {
    geometry: {
      longitude: position.longitude,
      latitude: position.latitude
    },
    attributes: { audiomAvatar: true, heading: position.heading }
  }
}

async function projectGeographic (
  surface: MountedMapSurface,
  longitude: number,
  latitude: number
): Promise<{ x: number, y: number } | null> {
  if (!surface.view.toScreen) return null
  const Point = await loadPointConstructor()
  const projected = surface.view.toScreen(new Point({ longitude, latitude }))
  if (projected?.x == null || projected.y == null) return null
  return { x: projected.x, y: projected.y }
}

/** View-container pixel delta into the compass overlay. Null when it cannot be measured. */
function overlayShift (view: MountedMapView): { x: number, y: number } | null {
  const viewNode = view.container
  const overlay = viewNode?.parentElement
  const viewBox = viewNode?.getBoundingClientRect?.()
  const overlayBox = overlay?.getBoundingClientRect?.()
  if (!viewBox || !overlayBox) return null
  return { x: viewBox.left - overlayBox.left, y: viewBox.top - overlayBox.top }
}

function toOverlay (view: MountedMapView, point: { x: number, y: number }): { x: number, y: number } {
  const shift = overlayShift(view)
  if (!shift) return point
  return { x: point.x + shift.x, y: point.y + shift.y }
}

function toView (view: MountedMapView, point: { x: number, y: number }): { x: number, y: number } {
  const shift = overlayShift(view)
  if (!shift) return point
  return { x: point.x - shift.x, y: point.y - shift.y }
}

/** Screen position of a reported avatar, or null when the view cannot project it. */
export async function avatarScreenPoint (
  surface: MountedMapSurface | null,
  position: ReportedAvatar | null
): Promise<{ x: number, y: number } | null> {
  if (!surface || !position || !surface.view.toScreen) return null
  const projected = await projectGeographic(surface, position.longitude, position.latitude)
  if (!projected) return null
  // toScreen is relative to the view container. The compass is a sibling of
  // that node, so shift into the overlay's box. Do not look up #audiom-embed
  // here: that node is a different size, and using it ties the compass to zoom.
  const viewNode = surface.view.container
  const overlay = viewNode?.parentElement
  if (!viewNode || !overlay) return projected
  const viewBox = viewNode.getBoundingClientRect()
  const shift = overlayShift(surface.view) ?? { x: 0, y: 0 }
  // Pin the indicator to the map edge rather than unmounting it off-screen.
  // Removing the node drops keyboard focus, which is what stopped navigation
  // at the corners once the avatar projected outside the view.
  const clamp = (value: number, size: number): number =>
    Math.min(Math.max(value, AUDIOM_COMPASS_RADIUS), Math.max(AUDIOM_COMPASS_RADIUS, size - AUDIOM_COMPASS_RADIUS))
  return {
    x: clamp(projected.x, viewBox.width) + shift.x,
    y: clamp(projected.y, viewBox.height) + shift.y
  }
}

/** Screen position of a geographic point in the compass overlay box, no clamp. */
export async function featureScreenPoint (
  surface: MountedMapSurface | null,
  longitude: number,
  latitude: number
): Promise<{ x: number, y: number } | null> {
  if (!surface || !surface.view.toScreen) return null
  const projected = await projectGeographic(surface, longitude, latitude)
  if (!projected) return null
  return toOverlay(surface.view, projected)
}

/**
 * Overlay pixel shifted into the map view, for a hit test at a drop.
 * Same shift mapPointFromScreen uses before toMap.
 */
export function dropViewPoint (
  surface: MountedMapSurface | null,
  screen: { x: number, y: number }
): { x: number, y: number } | null {
  const view = surface?.view
  if (!view) return null
  return toView(view, screen)
}

/**
 * Geographic point under a screen position in the compass overlay.
 * The overlay is a sibling of the view, so the point is shifted into the
 * view before Esri converts it. Null when the view cannot project it.
 */
export function mapPointFromScreen (
  surface: MountedMapSurface | null,
  screen: { x: number, y: number }
): { longitude: number, latitude: number } | null {
  const view = surface?.view
  if (!view?.toMap) return null
  const mapped = view.toMap(toView(view, screen))
  if (mapped?.longitude == null || mapped.latitude == null) return null
  if (!Number.isFinite(mapped.longitude) || !Number.isFinite(mapped.latitude)) return null
  return { longitude: mapped.longitude, latitude: mapped.latitude }
}

export function destroyMapSurface (surface: MountedMapSurface | null): void {
  if (surface) surface.destroyed = true
  surface?.keyHandle?.remove?.()
  surface?.clickHandle?.remove?.()
  const layer = surface?.avatarLayer
  const map = surface?.view.map
  if (layer) {
    layer.removeAll?.()
    if (map?.layers?.remove) map.layers.remove(layer)
    else map?.remove?.(layer)
    layer.destroy?.()
  }
  const view = surface?.view
  if (!view || view.destroyed) return
  try {
    // Esri defines destroy as a read-only method. Do not replace it.
    view.destroy?.()
  } catch (error) {
    console.error('Audiom could not destroy the map view', error)
  }
}

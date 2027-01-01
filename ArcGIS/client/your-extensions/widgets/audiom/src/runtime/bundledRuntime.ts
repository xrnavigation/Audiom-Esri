import type {
  HostRecord,
  Message,
  RuntimeHost,
  SourceSnapshot
} from '@xrnavigation/audiom-runtime/contract'
import {
  createInProcessRuntime,
  type InProcessRuntime,
  type InProcessRuntimeConfig
} from '@xrnavigation/audiom-runtime/in-process'
import { labelStyle } from '@xrnavigation/audiom-runtime/labels'
import { AUDIOM_LABEL_LAYER_ID, labelsForFeatures, labelSymbolPaint, queriedLabelsMatchLevel, thinLabels, type LabelFeature, type LabelGraphicSpec, type ScreenLabel } from './audiomLabels'
import { applyAudiomLabels, applyAudiomSymbols, holdAudiomRenderer, paintSignature, presentationField, rememberAudiomRenderer, restoreAudiomLabels, restoreAudiomSymbols, VectorStyleMode, type LabelLayer, type PresentationCatalog, type SymbolLayer, type SymbolModules } from './audiomSymbols'
import { FALLBACK_LAYER_SOURCE_ID, hitRecord, layerSourceId, type CatalogSource, type MapSnapshot, type SnapshotLayer, type SnapshotMapTypeHint, type SnapshotMapView } from './mapSnapshot'
import { AUDIOM_AVATAR_LAYER_ID } from './chrome'
import { namesAtPoint, showAvatar, type FeatureClickPoint, type MountedMapSurface } from './esriMapSurface'
import { lonLatToWebMercator, Wkid } from './spatialReference'
import { isTileLayerType } from '../utils/mapEnums'
import { ALL_FEATURES_WHERE, isLegendRecordId, legendRecordId } from './featureFields'
import { VISUAL_STYLE_OUTDOOR } from './vectorAppearance'
import { loadRulesFile } from './rulesStyle'
import type { ReportedAvatar } from './reportedAvatar'
import { RUNTIME_LOCALES, RUNTIME_TRANSLATIONS, runtimeLocale } from './runtimeLocales'

/**
 * The contract version this host implements. 1.1 adds host movement, styles,
 * and the fence; 1.2 the record the map hit-tested under the avatar; 1.3 each
 * source's field catalog and display field.
 */
export const HOST_CONTRACT_VERSION = '1.3'

/**
 * Minified names do not survive the widget build. The release check greps
 * for this literal, which the old session factory stamped and the published
 * runtime does not. It has to be applied on the program path: a bundle that
 * dropped that path must not still contain it.
 */
const AUDIOM_PROGRAM_BUILD = 'audiom-exb-program'

function stampProgramBuild<T extends object> (runtime: T): T {
  Object.defineProperty(runtime, 'programBuild', {
    configurable: true,
    enumerable: false,
    value: AUDIOM_PROGRAM_BUILD
  })
  return runtime
}

/** True when a runtime's `major.minor` contract version is at least this one. */
function contractAtLeast (version: string | undefined, major: number, minor: number): boolean {
  const [runtimeMajor, runtimeMinor] = (version || '').split('.').map(Number)
  if (!Number.isFinite(runtimeMajor) || !Number.isFinite(runtimeMinor)) return false
  return runtimeMajor > major || (runtimeMajor === major && runtimeMinor >= minor)
}

/**
 * A snapshot source as this runtime's contract takes it. A runtime older than
 * 1.3 rejects a source carrying `fields` or `displayField`, and infers its
 * statistics from the records instead.
 */
function sourceForRuntime (source: CatalogSource, runtimeContract: string | undefined): SnapshotSource {
  if (contractAtLeast(runtimeContract, 1, 3)) return source
  const { fields: _fields, displayField: _displayField, ...older } = source
  return older
}

type SnapshotSource = SourceSnapshot['sources'][number]
type Direction = 'up' | 'down' | 'left' | 'right'
const DIRECTIONS: readonly Direction[] = ['up', 'down', 'left', 'right']
type Extent = [number, number, number, number]

/** What the runtime's legend shows, from onStyleChanged. The paint follows it. */
export interface RuntimeStyle {
  statistic: { field: string, label: string } | null
  styleMode: VectorStyleMode
  labels: boolean
  floor: number | null
  /** Sources the user turned off in the legend. */
  hiddenSources: string[]
}

/** A feature the audio map has at a point: the tooltip's name and statistic. */
export interface PointFeature {
  name: string
  statistic: { field: string, label: string, value: number } | null
}

export interface BundledRuntimeOptions {
  instanceId: string
  /** The element the runtime mounts its viewer into, over the Esri map. */
  container: HTMLElement
  onStatus: (status: string) => void
  /** The configured map centre. The map opens there instead of at the data's centre. */
  start?: { longitude?: number, latitude?: number }
  /** Meters per step. */
  stepSize?: number
  /** Where the viewer's logo and other assets are served. */
  assetBase?: string
  soundpackUrl?: string
  /** The sibling `/default` pack for cues the primary pack does not ship. */
  soundpackFallbackUrl?: string
  /** The Experience Builder locale, such as `en-us`. */
  locale?: string
}

export interface BundledRuntimeHandle {
  runtime: InProcessRuntime
  lastError: string
  /** Number of sources in the last snapshot the runtime applied. */
  appliedSources: number
  avatar: ReportedAvatar | null
  /** True only after Audiom reports a position. The widget never invents one. */
  reported: boolean
  /** Called only when Audiom reports a new avatar state. */
  onReported?: (avatar: ReportedAvatar) => void
  /** True when Audiom asked the host to unlock audio. */
  activationRequired: boolean
  /** The legend's style, once the runtime has opened its map. */
  style: RuntimeStyle | null
  onStyle?: (style: RuntimeStyle) => void
  /** Resolves once the runtime accepted this host's hello. */
  ready: Promise<void>
  /** The map mounted after this runtime started. The indicator is drawn on it. */
  bindSurface: (surface: MountedMapSurface | null) => void
  /** One arrow-key step (up, down, left, right). True when the avatar moved or turned. */
  move: (direction: string) => Promise<boolean>
  /** Drop the indicator. False when a wall or the fence refused the point. */
  drop: (longitude: number, latitude: number) => Promise<boolean>
  /** Put the indicator at a typed centre. Not a user drop: no fence, no landing tone. */
  place: (longitude: number, latitude: number) => Promise<void>
  /** Resume audio. Call it inside the user's key press or click. */
  resumeAudio: () => Promise<boolean>
  /**
   * Say the places the map names at this point. A legend eye calls this
   * after the layer is hidden, so speech matches the tooltip.
   */
  speakPlaces: (longitude: number, latitude: number) => Promise<void>
  describePoint: (longitude: number, latitude: number) => Promise<PointFeature[]>
  /**
   * The record the map hit-tested under the avatar at this point. The runtime
   * plays its encounter sound when its own features there did not hold it.
   */
  playHit: (longitude: number, latitude: number, record: HostRecord) => Promise<'statistic' | 'step' | 'none'>
  /** Rule outputs per attribute row, null where the rules exclude it. */
  evaluate: (
    rulesUrl: string,
    mapType: SnapshotSource['mapType'],
    attributes: Array<Record<string, unknown>>
  ) => Promise<Array<Record<string, unknown> | null>>
  replaceSources: (snapshot: MapSnapshot) => Promise<void>
  setStepSize: (meters: number) => Promise<void>
  /** [west, south, east, north]; null fences navigation to the data again. */
  setNavigationExtent: (extent: Extent | null) => Promise<void>
  focusMap: () => Promise<void>
  dispose: () => Promise<void>
}

type JsonValue = string | number | boolean | null

/** The contract copies plain JSON only. Drop what JSON would lose. */
function jsonAttributes (attributes: Record<string, unknown>): Record<string, JsonValue> {
  const kept: Record<string, JsonValue> = {}
  for (const [key, value] of Object.entries(attributes)) {
    if (value === null) kept[key] = null
    else if (typeof value === 'string' || typeof value === 'boolean') kept[key] = value
    else if (typeof value === 'number' && Number.isFinite(value)) kept[key] = value
  }
  return kept
}

function errorMessage (error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Run the published Audiom runtime in this widget. The runtime mounts its
 * viewer (menus, legend, speech) into `container`; the Esri map stays the
 * visual map, and the widget drives the avatar through the contract.
 */
export function startBundledRuntime (options: BundledRuntimeOptions): BundledRuntimeHandle {
  const { instanceId, onStatus } = options
  const sessionId = `${instanceId}-session`
  // One sequence for this host's calls and its event results. Each side of
  // the runtime only needs its own messages to increase.
  let sequence = 0
  const message = <T>(payload: T): Message<T> => ({
    sessionId,
    hostViewGeneration: 0,
    sequence: sequence++,
    payload
  })
  const applied = () => Promise.resolve(message({ status: 'applied' as const }))
  let stateRevision = 0
  // The map is mounted after this runtime starts. The indicator is drawn on
  // the surface that exists at report time.
  let drawnSurface: MountedMapSurface | null = null
  // The runtime's last status, shown again when the error over it clears.
  let runtimeStatus = ''
  // The contract version the runtime answered hello with.
  let runtimeContract: string | undefined

  const handle = {
    lastError: '',
    appliedSources: 0,
    avatar: null,
    reported: false,
    activationRequired: false,
    style: null
  } as unknown as BundledRuntimeHandle

  const host: RuntimeHost = {
    onAvatarChanged: ({ payload }) => {
      const avatar = {
        longitude: payload.position[0],
        latitude: payload.position[1],
        heading: payload.orientation
      }
      handle.avatar = avatar
      handle.reported = true
      handle.onReported?.(avatar)
      // The indicator is a geographic point. Panning or zooming the map
      // must not move it, and a report must not recenter the map on it.
      void showAvatar(drawnSurface, avatar)
      return applied()
    },
    // The widget has no selection of its own. Accept, as before.
    requestSelection: ({ payload }) =>
      Promise.resolve(message({ status: 'accepted' as const, selectionRevision: payload.baseRevision })),
    requestViewpoint: ({ payload }) => {
      onStatus(`Viewpoint ${payload.center[0]}, ${payload.center[1]}`)
      return applied()
    },
    requestHostFocus: () => Promise.resolve(message({ status: 'focused' as const })),
    onFocusChanged: () => applied(),
    onActivationRequired: () => {
      handle.activationRequired = true
      onStatus('Select the map to turn sound on')
      return applied()
    },
    onFeatureEntered: () => {
      onStatus('Entered')
      return applied()
    },
    onFeatureExited: () => applied(),
    onRuntimeStatus: ({ payload }) => {
      runtimeStatus = payload.status
      onStatus(payload.status)
      return applied()
    },
    onRuntimeError: ({ payload }) => {
      handle.lastError = payload.message
      onStatus(payload.message)
      return applied()
    },
    // Contract 1.2: the error shown has passed, such as audio that loaded on
    // the next sound-on. The runtime's own status is shown again.
    onRuntimeErrorCleared: ({ payload }) => {
      if (handle.lastError === payload.message) {
        handle.lastError = ''
        onStatus(runtimeStatus)
      }
      return applied()
    },
    onStyleChanged: ({ payload }) => {
      const style: RuntimeStyle = {
        statistic: payload.statistic,
        styleMode: payload.styleMode as VectorStyleMode,
        labels: payload.labels,
        floor: payload.floor,
        hiddenSources: [...payload.hiddenSources]
      }
      handle.style = style
      handle.onStyle?.(style)
      return applied()
    }
  }

  const start = options.start
  const startPoint: [number, number] | undefined =
    start && Number.isFinite(start.longitude) && Number.isFinite(start.latitude)
      ? [start.longitude as number, start.latitude as number]
      : undefined
  const locale = runtimeLocale(options.locale)
  const resolveRules: InProcessRuntimeConfig['resolveRules'] = async (rulesRef) => {
    if (rulesRef.type !== 'url') {
      throw new Error('This widget has no Audiom account for managed rules')
    }
    return await loadRulesFile(rulesRef.url) as Awaited<ReturnType<InProcessRuntimeConfig['resolveRules']>>
  }
  handle.runtime = stampProgramBuild(createInProcessRuntime({
    // The tooltip asks each visible layer. Speech must use that answer:
    // the snapshot under the avatar is empty on a wide map, so a step said
    // Empty Space while the tooltip named the county.
    placeNames: async (position) => {
      const view = drawnSurface?.view
      if (!view?.map) throw new Error('The map is not ready to name this step')
      return namesAtPoint(view, position[0], position[1])
    },
    sessionId,
    container: options.container,
    // LngLat is a branded [lng, lat] tuple; the brand has no runtime form.
    start: startPoint as unknown as InProcessRuntimeConfig['start'],
    resolveRules,
    options: {
      instanceId,
      assetBase: options.assetBase,
      soundpack: options.soundpackUrl,
      // Absent, the runtime looks for /default on this page's own origin.
      defaultSoundpack: options.soundpackFallbackUrl ?? options.soundpackUrl,
      customStepSize: options.stepSize,
      hideWelcome: true,
      locale,
      locales: RUNTIME_LOCALES,
      translationResources: RUNTIME_TRANSLATIONS
    }
  }, host))

  const fail = (error: unknown) => {
    handle.lastError = errorMessage(error)
    onStatus(handle.lastError)
  }
  // Hello before the first snapshot: the runtime sends onStyleChanged only
  // to a host that said hello with 1.1 before its map opened.
  handle.ready = handle.runtime.hello(message({
    product: 'Experience Builder',
    version: (window as { jimuConfig?: { exbVersion?: string } }).jimuConfig?.exbVersion || 'unknown',
    contractVersion: HOST_CONTRACT_VERSION,
    capabilities: ['existing-map']
  })).then((answer) => {
    runtimeContract = answer.payload.contractVersion
  })
  handle.ready.catch(fail)

  handle.bindSurface = (next) => {
    drawnSurface = next
  }
  handle.move = async (direction) => {
    if (!DIRECTIONS.includes(direction as Direction)) return false
    const result = await handle.runtime.moveAvatar(message({
      move: { type: 'step', direction: direction as Direction }
    }))
    return result.payload.status === 'moved'
  }
  handle.drop = async (longitude, latitude) => {
    const result = await handle.runtime.moveAvatar(message({
      move: { type: 'drop', position: [longitude, latitude] }
    }))
    return result.payload.status === 'moved'
  }
  handle.speakPlaces = (longitude, latitude) =>
    handle.runtime.speakPlaces([longitude, latitude])
  handle.place = async (longitude, latitude) => {
    await handle.runtime.restoreAvatar(message({
      position: [longitude, latitude],
      orientation: handle.avatar?.heading ?? 0
    }))
  }
  handle.resumeAudio = () => {
    // No await before this call: the runtime starts the resume inside it,
    // while the user's gesture still counts.
    let pending: Promise<unknown>
    try {
      pending = handle.runtime.resumeAudio(message({}))
    } catch {
      return Promise.resolve(false)
    }
    return pending.then(() => {
      handle.activationRequired = false
      return true
    }, () => false)
  }
  handle.describePoint = async (longitude, latitude) => {
    const result = await handle.runtime.describePoint(message({ position: [longitude, latitude] }))
    return result.payload.features.map((feature) => ({
      name: feature.name,
      statistic: feature.statistic
    }))
  }
  handle.playHit = async (longitude, latitude, record) => {
    try {
      const result = await handle.runtime.playHostHit(message({
        position: [longitude, latitude],
        record
      }))
      return result.payload.played
    } catch {
      // No map open, or a superseded hit: nothing plays.
      return 'none'
    }
  }
  handle.evaluate = async (rulesUrl, mapType, attributes) => {
    // The return annotation is the contextual type. Without it, `null` widens
    // to any and the paint record is not a HostRecord.
    const records = attributes.map((row, index): HostRecord => ({
      key: { mainDataSourceId: instanceId, backingLayerId: 'paint', recordId: String(index) },
      attributes: jsonAttributes(row),
      geometry: null
    }))
    const result = await handle.runtime.evaluateRecords(message({
      rulesRef: { type: 'url', url: rulesUrl },
      mapType,
      records
    }))
    return result.payload.outputs
  }
  handle.replaceSources = async (snapshot) => {
    await handle.ready
    stateRevision += 1
    const revision = stateRevision
    await handle.runtime.replaceSources(message({
      snapshot: { sources: snapshot.sources.map((source) => sourceForRuntime(source, runtimeContract)) },
      stateRevision: revision
    }))
    handle.appliedSources = snapshot.sources.length
    // A configuration whose eye is off is in the legend but not navigable.
    await handle.runtime.setEffectiveState(message({
      state: {
        sources: snapshot.sources.map((source) => ({
          id: source.id,
          available: !snapshot.unavailable.includes(source.id),
          inScale: true
        })),
        floor: null,
        time: null
      },
      stateRevision: revision
    }))
  }
  handle.setStepSize = async (meters) => {
    await handle.runtime.setStepSize(message({ meters }))
  }
  handle.setNavigationExtent = async (extent) => {
    await handle.runtime.setNavigationExtent(message({ extent }))
  }
  handle.focusMap = async () => {
    await handle.runtime.focusRuntime(message({ target: 'map' }))
  }
  handle.dispose = async () => {
    handle.onReported = undefined
    handle.onStyle = undefined
    await handle.runtime.setHostLifecycle(message({
      widgetState: 'destroyed',
      viewState: 'inactive',
      authState: 'anonymous'
    }))
  }
  return handle
}

/**
 * Tell the runtime which painted graphic a move landed on, so a plot or room
 * drawn only on the Esri map plays its sound instead of the empty step. The
 * load position and a landing with no painted graphic send nothing.
 */
export function sendFollowHit (
  handle: BundledRuntimeHandle,
  /** The data source id the snapshot keys records with. */
  dataSourceId: string,
  point: FeatureClickPoint | null,
  mapTypes?: readonly SnapshotMapTypeHint[]
): Promise<'statistic' | 'step' | 'none'> {
  if (!point || point.openPopup === false || !point.layer || !point.attributes) {
    return Promise.resolve('none')
  }
  const record = hitRecord(dataSourceId, point.layer as SnapshotLayer, { attributes: point.attributes }, mapTypes)
  return handle.playHit(point.longitude, point.latitude, record)
}

export function bundledStatus (
  handle: BundledRuntimeHandle | null,
  waiting: boolean
): string {
  if (handle?.lastError) return handle.lastError
  if (waiting) return 'Waiting for the existing map'
  if (!handle) return 'Starting Audiom'
  return `Using the existing map (${handle.appliedSources} layers)`
}

/**
 * Flip the operational draw order and keep it there. The web map draws its
 * first layer on top; this puts that layer on the bottom so the stack can be
 * compared with the embed. Avatar and label layers stay above it.
 */
function reverseOperationalDrawOrder (jimuMapView: SnapshotMapView | undefined): void {
  const map = labelMap(jimuMapView) as (LabelDrawMap & {
    __audiomOriginalDrawOrder?: string[]
  }) | undefined
  const layers = map?.layers
  if (!map || !layers?.forEach || !layers.reorder) return
  const indexOf = (layers as { indexOf?: (layer: unknown) => number }).indexOf
  if (!indexOf) return
  const operational: LabelDrawLayer[] = []
  layers.forEach((layer) => {
    if (!layer?.id) return
    if (layer.id === AUDIOM_AVATAR_LAYER_ID || layer.id === AUDIOM_LABEL_LAYER_ID) return
    if (isTileLayerType(layer.type)) return
    operational.push(layer)
  })
  if (operational.length < 2) return
  if (!map.__audiomOriginalDrawOrder) {
    map.__audiomOriginalDrawOrder = operational.map((layer) => layer.id as string)
  }
  const desired = [...map.__audiomOriginalDrawOrder].reverse()
  const start = indexOf.call(layers, operational[0])
  if (start < 0) return
  desired.forEach((id, offset) => {
    const layer = operational.find((item) => item.id === id)
    if (layer) layers.reorder?.(layer, start + offset)
  })
}

/**
 * Paint Audiom fill, stroke, width, opacity, dash, and pattern onto layers
 * already on the Esri map, and the room-name text the embed draws on top.
 * Names are text graphics. Esri's labeling engine did not draw them.
 * Travel and indoor with no stamped styles get the embed's category colors
 * and patterns. Heatmap still paints its statistic. A filtered host
 * choropleth is left alone.
 * No-op when the symbol modules are absent.
 * Host renderers are saved and restored on unmount.
 */
export async function paintAudiomStyles (
  jimuMapView: SnapshotMapView | undefined,
  snapshot?: MapSnapshot,
  mode: VectorStyleMode = VectorStyleMode.Both,
  field?: string,
  paletteIndex?: number,
  mapType?: string,
  showLabels = true,
  level?: number | null
): Promise<void> {
  const layers = jimuMapView?.view?.map?.allLayers || jimuMapView?.map?.allLayers
  if (!layers || !snapshot) return
  reverseOperationalDrawOrder(jimuMapView)
  // Before any await. A legend eye must not wait on a symbol reload, or the
  // web map's statistic renderer draws for a frame. A class-breaks hold on a
  // filtered choropleth is the blank map: do not put that paint back.
  layers.forEach((layer) => {
    const symbol = layer as SymbolLayer
    // None must not put the last color or pattern renderer back before the
    // flat fill is assigned.
    if (mode === VectorStyleMode.None || mode === VectorStyleMode.Hidden) return
    if (symbol.__audiomRenderer) holdAudiomRenderer(symbol)
  })
  const queried = snapshot.queriedLayers || []
  const specs: LabelGraphicSpec[] = []
  layers.forEach((layer) => {
    const sourceId = layerSourceId(layer)
    const match = queried.find((item) => layerSourceId(item) === sourceId)
    const title = (match?.title || layer.title || '').trim().toLowerCase()
    // Sites is "Esri Redlands Main Campus". That web-map title is not a room.
    const catalog = Boolean(match?.floorCatalog) ||
      title === 'sites' || title === 'facilities' || title === 'levels' || title === 'details'
    if (!match && !catalog) return
    applyAudiomLabels(layer as LabelLayer, mode, false, { floorCatalog: catalog })
    // A hidden layer is not on screen. Its names must not stay in the overlay
    // after the eye moves to the next layer.
    if (!showLabels || !match || catalog || layer.visible === false) return
    specs.push(...labelsForFeatures(match.features, level ?? null, {
      roomLayer: title === 'units' || title.includes('unit'),
      strictLevel: level != null
    }))
  })
  // The query copy can lose its rings. Ruled or unit records still have the
  // room name and a geographic shape. A site record has neither a use type
  // nor a rules name, so it is not a caption.
  if (showLabels && !specs.length) {
    // A hidden layer's names must not come back through this fallback.
    const visibleIds = new Set<string>()
    layers.forEach((layer) => {
      if (layer.visible === false) return
      visibleIds.add(layerSourceId(layer))
    })
    const visibleRecords = snapshot.sources
      .filter((source) => visibleIds.has(source.id))
      .flatMap((source) => source.records)
    specs.push(...labelsForFeatures(visibleRecords.filter((record) => {
      const attributes = record.attributes
      return attributes.ruleType || attributes.ruleName || attributes.USE_TYPE ||
        attributes.use_type || attributes.levelOrdinal != null
    }).map((record) => ({
      attributes: record.attributes,
      geometry: record.geometry ?? undefined
    })), level ?? null, { strictLevel: level != null }))
  }
  // The snapshot often has no rings. The Units layer on the view does.
  // Query the selected floor by id. The layer-view filter is still the
  // previous floor until that filter is written, and using it left the
  // overlay one switch behind.
  const drawn = labelView(jimuMapView)
  if (drawn) drawn.__audiomLabelLevel = level ?? null
  const token = claimLabelDraw(drawn)
  const labels = (async () => {
    const live = showLabels ? await labelsFromMap(jimuMapView, level ?? null) : null
    if (!labelDrawCurrent(labelView(jimuMapView), token)) return
    if (live) specs.splice(0, specs.length, ...live)
    await drawAudiomLabels(jimuMapView, specs, mode, showLabels)
  })()
  bindLabelZoom(jimuMapView, (requery) => {
    const current = labelView(jimuMapView)?.__audiomLabelLevel ?? level ?? null
    void refreshRoomLabels(jimuMapView, mode, showLabels, current, requery)
  })
  let modules: SymbolModules
  try {
    const loaded = await import('jimu-core').then((jimu) =>
      jimu.loadArcGISJSAPIModules([
        'esri/symbols/SimpleFillSymbol',
        'esri/symbols/SimpleLineSymbol',
        'esri/symbols/SimpleMarkerSymbol',
        'esri/renderers/UniqueValueRenderer',
        'esri/symbols/PictureFillSymbol',
        'esri/renderers/ClassBreaksRenderer',
        'esri/renderers/SimpleRenderer'
      ])
    ) as unknown[]
    modules = {
      SimpleFillSymbol: loaded[0] as SymbolModules['SimpleFillSymbol'],
      SimpleLineSymbol: loaded[1] as SymbolModules['SimpleLineSymbol'],
      SimpleMarkerSymbol: loaded[2] as SymbolModules['SimpleMarkerSymbol'],
      UniqueValueRenderer: loaded[3] as SymbolModules['UniqueValueRenderer'],
      PictureFillSymbol: loaded[4] as new (properties: unknown) => unknown,
      ClassBreaksRenderer: loaded[5] as SymbolModules['ClassBreaksRenderer'],
      SimpleRenderer: loaded[6] as SymbolModules['SimpleRenderer']
    }
  } catch {
    await labels
    return
  }
  // Do not restore before painting. Restoring assigns the host renderer
  // back, which is the flash of the original Esri colors. Unmount restores.
  const catalogs = new Map<string, PresentationCatalog>()
  const paintableLayers: SymbolLayer[] = []
  layers.forEach((layer) => paintableLayers.push(layer as SymbolLayer))
  await Promise.all(paintableLayers.map(async (layer) => {
    const sourceId = layerSourceId(layer)
    const match = queried.find((item) => layerSourceId(item) === sourceId)
    if (layer.visible === false || !match?.features?.length) return
    const source = sourceForLayer(snapshot, layer, sourceId)
    const layerType = source?.mapType || mapType
    if (layerType === 'heatmap' || match.rulesRef) return
    const sample = match.features[0]?.attributes || {}
    const field = presentationField(layer, sample) || presentationField(layer, {})
    if (!field) return
    const where = layer.definitionExpression || ''
    const cached = layer.__audiomPresentationCatalog
    const signature = paintSignature(mode, layerType, Boolean(match.rulesRef), cached, field)
    // A loaded paint must not query again. The query refreshes the layer and
    // the web map renderer shows until the new symbols load.
    if (layer.__audiomPaintSignature === signature && layer.__audiomRenderer) {
      holdAudiomRenderer(layer)
      if (cached) catalogs.set(sourceId, cached)
      return
    }
    const values = cached && cached.field === field && cached.where === where
      ? cached.values
      : await distinctFieldValues(layer, field)
    if (!values.length) return
    layer.__audiomPresentationCatalog = { field, where, values }
    catalogs.set(sourceId, { field, values })
  }))
  layers.forEach((layer) => {
    const sourceId = layerSourceId(layer)
    const match = queried.find((item) => layerSourceId(item) === sourceId)
    const matched = match as (SnapshotLayer & { features?: Array<{ attributes?: Record<string, unknown> }> }) | undefined
    const features = matched?.features
    if (!features?.length) return
    const paintable = layer as SymbolLayer
    if (!paintable.objectIdField && matched?.objectIdField) {
      paintable.objectIdField = matched.objectIdField
    }
    const extents = (matched as { fieldExtents?: Record<string, { min: number, max: number }> } | undefined)?.fieldExtents
    const source = sourceForLayer(snapshot, layer, sourceId)
    const layerType = source?.mapType || mapType
    const rulesApplied = Boolean(matched?.rulesRef)
    const catalog = catalogs.get(sourceId) || paintable.__audiomPresentationCatalog
    const signature = paintSignature(mode, layerType, rulesApplied, catalog, field)
    if (paintable.__audiomPaintSignature === signature && paintable.__audiomRenderer) {
      holdAudiomRenderer(paintable)
    } else if (applyAudiomSymbols(
      paintable, modules, features, mode, field, extents, paletteIndex, layerType, rulesApplied,
      VISUAL_STYLE_OUTDOOR, catalog
    )) {
      rememberAudiomRenderer(paintable, signature)
    }
    rememberLegendNames(snapshot, source, catalog)
  })
  await labels
}

interface DistinctQuery {
  where?: string
  outFields?: string[]
  returnGeometry?: boolean
  returnDistinctValues?: boolean
  start?: number
  resultOffset?: number
  num?: number
}

interface DistinctLayer {
  definitionExpression?: string | null
  createQuery?: () => DistinctQuery
  queryFeatures?: (query: DistinctQuery) => Promise<{
    features?: Array<{ attributes?: Record<string, unknown> }>
    exceededTransferLimit?: boolean
  }>
}

const DISTINCT_PAGE = 2000
const DISTINCT_ROW_CAP = 20000

function sourceForLayer (
  snapshot: MapSnapshot,
  layer: { id?: string, title?: string },
  sourceId: string
): CatalogSource | undefined {
  return snapshot.sources.find((item) =>
    item.id === sourceId || item.id === layer.id || item.name === layer.title
  )
}

/** Every value of the column the embed colors, not only the neighborhood page. */
async function distinctFieldValues (layer: SymbolLayer, field: string): Promise<string[]> {
  const queryable = layer as DistinctLayer
  if (typeof queryable.queryFeatures !== 'function' || typeof queryable.createQuery !== 'function') return []
  const values = new Set<string>()
  let start = 0
  try {
    for (;;) {
      const query = queryable.createQuery()
      query.where = queryable.definitionExpression || query.where || ALL_FEATURES_WHERE
      query.outFields = [field]
      query.returnGeometry = false
      query.returnDistinctValues = false
      query.start = start
      query.resultOffset = start
      query.num = DISTINCT_PAGE
      const result = await queryable.queryFeatures(query)
      const features = result.features || []
      const before = values.size
      for (const feature of features) {
        const value = feature.attributes?.[field]
        if (typeof value === 'string' && value.trim()) values.add(value.trim())
      }
      if (
        !features.length ||
        values.size === before ||
        (!result.exceededTransferLimit && features.length < DISTINCT_PAGE) ||
        start > DISTINCT_ROW_CAP
      ) break
      start += features.length
    }
  } catch {
    return []
  }
  return [...values]
}

/** Names the style legend lists. A second paint must not append them again. */
function rememberLegendNames (
  snapshot: MapSnapshot,
  source: { id?: string, records?: HostRecord[] } | undefined,
  catalog: PresentationCatalog | undefined
): void {
  if (!source?.records || !catalog?.values.length) return
  if (source.records.some((record) => isLegendRecordId(record.key.recordId))) return
  const dataSourceId = source.records[0]?.key.mainDataSourceId || source.id || FALLBACK_LAYER_SOURCE_ID
  const backing = source.id || FALLBACK_LAYER_SOURCE_ID
  for (const value of catalog.values) {
    source.records.push({
      key: {
        mainDataSourceId: dataSourceId,
        backingLayerId: backing,
        recordId: legendRecordId(value)
      },
      attributes: { name: value },
      geometry: null
    })
  }
}

interface LabelDrawLayer {
  id?: string
  type?: string
  visible?: boolean
  removeAll?: () => void
  add?: (graphic: unknown) => void
  addMany?: (graphics: unknown[]) => void
  destroy?: () => void
}

interface LabelScreenGraphic {
  attributes?: { audiomLabel?: boolean }
}

interface LabelScreenGraphics {
  add?: (graphic: unknown) => void
  remove?: (graphic: unknown) => void
  forEach?: (fn: (graphic: LabelScreenGraphic) => void) => void
}

interface LabelDrawMap {
  add?: (layer: unknown) => void
  remove?: (layer: unknown) => void
  layers?: {
    add?: (layer: unknown, index?: number) => void
    remove?: (layer: unknown) => void
    reorder?: (layer: unknown, index: number) => void
    length?: number
    forEach?: (fn: (layer: LabelDrawLayer) => void) => void
  }
  allLayers?: { forEach: (fn: (layer: LabelDrawLayer) => void) => void }
}

function labelMap (jimuMapView: SnapshotMapView | undefined): LabelDrawMap | undefined {
  return (jimuMapView?.view?.map || jimuMapView?.map) as LabelDrawMap | undefined
}

function labelScreen (jimuMapView: SnapshotMapView | undefined): LabelScreenGraphics | undefined {
  return (jimuMapView?.view as { graphics?: LabelScreenGraphics } | undefined)?.graphics
}

interface LabelZoomView {
  zoom?: number
  width?: number
  height?: number
  spatialReference?: { wkid?: number }
  center?: { spatialReference?: { wkid?: number } }
  extent?: { xmin?: number, ymin?: number, xmax?: number, ymax?: number }
  rotation?: number
  stationary?: boolean
  toScreen?: (point: unknown) => { x: number, y: number } | null
  watch?: (property: string, callback: (value: unknown) => void) => { remove?: () => void }
  whenLayerView?: (layer: unknown) => Promise<FloorLayerView | undefined>
  map?: {
    allLayers?: {
      forEach: (fn: (layer: RoomQueryLayer) => void) => void
    }
  }
  __audiomLabelZoom?: { remove?: () => void }
  __audiomLabelRedraw?: (requery: boolean) => void
  __audiomLabelToken?: number
  __audiomScreenTries?: number
  __audiomLabelLater?: boolean
  __audiomRoomFeatures?: LabelFeature[]
  __audiomFloorFiltered?: boolean
  __audiomFloorIds?: string[]
  __audiomLabelLevel?: number | null
  __audiomLabelRepaintTimer?: number
}

interface RoomQueryLayer {
  id?: string
  title?: string
  type?: string
  visible?: boolean
  watch?: (property: string, callback: () => void) => { remove?: () => void }
  createQuery?: () => RoomQuery
  queryFeatures?: (query: RoomQuery) => Promise<{ features?: LabelFeature[] }>
}

interface FloorLayerView {
  filter?: { where?: string }
  watch?: (property: string, callback: () => void) => { remove?: () => void }
  __audiomFilterWatch?: boolean
}

/** Must match the widget and the embed. A floor or layer switch asks for a new paint. */
const LABEL_REPAINT_EVENT = 'audiom-embed-paint'

function claimLabelDraw (view: LabelZoomView | undefined): number {
  if (!view) return 0
  const token = (view.__audiomLabelToken || 0) + 1
  view.__audiomLabelToken = token
  return token
}

function labelDrawCurrent (view: LabelZoomView | undefined, token: number): boolean {
  return !view || view.__audiomLabelToken === token
}

function requestLabelRepaint (view: LabelZoomView | undefined): void {
  if (!view || typeof window === 'undefined') return
  window.clearTimeout(view.__audiomLabelRepaintTimer || 0)
  view.__audiomLabelRepaintTimer = window.setTimeout(() => {
    window.dispatchEvent(new Event(LABEL_REPAINT_EVENT))
  }, 60)
}

function watchFloorFilter (view: LabelZoomView | undefined, layerView: FloorLayerView | undefined): void {
  if (!view || !layerView || layerView.__audiomFilterWatch || typeof layerView.watch !== 'function') return
  layerView.__audiomFilterWatch = true
  layerView.watch('filter', () => requestLabelRepaint(view))
}

function sqlString (value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

function floorWhereFor (ids: readonly string[]): string {
  if (ids.length === 1) return `LEVEL_ID = ${sqlString(ids[0])}`
  return `LEVEL_ID IN (${ids.map(sqlString).join(', ')})`
}

interface RoomQuery {
  where?: string
  geometry?: unknown
  spatialRelationship?: string
  returnGeometry?: boolean
  outFields?: string[]
  outSpatialReference?: { wkid: number }
}

function readLabelZoom (jimuMapView: SnapshotMapView | undefined): number {
  const zoom = (jimuMapView?.view as LabelZoomView | undefined)?.zoom
  return typeof zoom === 'number' && Number.isFinite(zoom) ? zoom : Number.NaN
}

function labelView (jimuMapView: SnapshotMapView | undefined): LabelZoomView | undefined {
  return jimuMapView?.view as LabelZoomView | undefined
}

function roomLayerTitle (title: string | undefined): boolean {
  const key = (title || '').trim().toLowerCase()
  return key === 'units' || key.includes('unit')
}

/**
 * Room captions from the layer that is on screen. The selected floor's ids
 * are the query. The layer-view filter is still the previous floor when the
 * legend switches, and reading it left the overlay one layer behind.
 * Null when this map has no Units layer and the snapshot path should run,
 * or when the only rows in hand are still that previous floor.
 */
async function labelsFromMap (
  jimuMapView: SnapshotMapView | undefined,
  level: number | null
): Promise<LabelGraphicSpec[] | null> {
  const view = labelView(jimuMapView)
  const layers = view?.map?.allLayers
  if (!view || !layers) return null
  const rooms: RoomQueryLayer[] = []
  const catalogs: RoomQueryLayer[] = []
  layers.forEach((layer) => {
    const title = (layer.title || '').trim().toLowerCase()
    if (layer.type !== 'feature' || typeof layer.queryFeatures !== 'function') return
    if (title === 'levels') catalogs.push(layer)
    if (roomLayerTitle(layer.title) && layer.visible !== false) rooms.push(layer)
  })
  if (!rooms.length) return null
  const started = view.__audiomLabelToken || 0
  const levelName = new Map<string, string>()
  const levelOrdinal = new Map<string, number>()
  const levelIdRaw = new Map<string, string>()
  for (const catalog of catalogs) {
    try {
      const query = catalog.createQuery?.()
      if (!query) continue
      query.where = '1=1'
      query.returnGeometry = false
      query.outFields = ['LEVEL_ID', 'NAME', 'VERTICAL_ORDER']
      const result = await catalog.queryFeatures?.(query)
      for (const feature of result?.features || []) {
        const attributes = feature.attributes || {}
        const rawId = textAttribute(attributes.LEVEL_ID)
        const id = rawId.toUpperCase()
        if (!id) continue
        if (!levelIdRaw.has(id)) levelIdRaw.set(id, rawId)
        const name = textAttribute(attributes.NAME)
        if (name) levelName.set(id, name)
        const order = attributes.VERTICAL_ORDER
        if (typeof order === 'number' && Number.isFinite(order)) levelOrdinal.set(id, order)
      }
    } catch {
      // A missing catalog still leaves the room NAME as the caption.
    }
  }
  let viewFilter = ''
  for (const layer of rooms) {
    const layerView = view.whenLayerView ? await view.whenLayerView(layer) : undefined
    watchFloorFilter(view, layerView)
    if (!viewFilter && layerView?.filter?.where) viewFilter = layerView.filter.where
  }
  const selectedIds = level == null ? [] : [...levelOrdinal.entries()]
    .filter(([, order]) => order === level)
    .map(([id]) => levelIdRaw.get(id) || id)
  const stamp = (rows: LabelFeature[]): LabelFeature[] => {
    for (const feature of rows) {
      const attributes = feature.attributes || {}
      const id = textAttribute(attributes.LEVEL_ID).toUpperCase()
      if (!attributes.levelName && id && levelName.has(id)) attributes.levelName = levelName.get(id)
      if (attributes.levelOrdinal == null && id && levelOrdinal.has(id)) {
        attributes.levelOrdinal = levelOrdinal.get(id)
      }
      feature.attributes = attributes
    }
    return rows
  }
  const queryRooms = async (where: string): Promise<LabelFeature[]> => {
    const collected: LabelFeature[] = []
    for (const layer of rooms) {
      try {
        const query = layer.createQuery?.()
        if (!query) continue
        query.where = where
        query.returnGeometry = true
        query.outFields = ['*']
        query.outSpatialReference = { wkid: Wkid.Wgs84 }
        const result = await layer.queryFeatures?.(query)
        for (const feature of result?.features || []) {
          collected.push({
            attributes: { ...(feature.attributes || {}) },
            geometry: feature.geometry
          })
        }
      } catch (error) {
        // eslint-disable-next-line no-console
        console.error('Audiom room labels skipped', layer.title || layer.id, error)
      }
    }
    return stamp(collected)
  }
  let features: LabelFeature[] = []
  let floorFiltered = false
  if (selectedIds.length) {
    features = await queryRooms(floorWhereFor(selectedIds))
    floorFiltered = features.length > 0
  }
  // An id query that missed (another floor field, or a floor with no rooms)
  // may still use the view filter. A filter that names the previous floor
  // must not replace the labels for the floor just selected.
  if (!features.length) {
    const fromView = await queryRooms(viewFilter || '1=1')
    if (level != null && !queriedLabelsMatchLevel(fromView, level)) return null
    features = fromView
    floorFiltered = Boolean(viewFilter)
  }
  // A newer switch claimed the draw. Caching this result would put the
  // previous floor back on the next zoom.
  if ((view.__audiomLabelToken || 0) !== started) return null
  view.__audiomRoomFeatures = features
  view.__audiomFloorFiltered = floorFiltered
  view.__audiomFloorIds = selectedIds
  return placeRoomFeatures(view, level)
}

function placeRoomFeatures (view: LabelZoomView, level: number | null): LabelGraphicSpec[] {
  return labelsForFeatures(view.__audiomRoomFeatures || [], view.__audiomFloorFiltered ? null : level, {
    roomLayer: true,
    strictLevel: true,
    floorIds: view.__audiomFloorIds
  })
}

function textAttribute (value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return typeof value === 'string' ? value.trim() : ''
}

async function refreshRoomLabels (
  jimuMapView: SnapshotMapView | undefined,
  mode: VectorStyleMode,
  showLabels: boolean,
  level: number | null,
  requery: boolean
): Promise<void> {
  const view = labelView(jimuMapView)
  if (!view) return
  if (!showLabels) {
    await drawAudiomLabels(jimuMapView, [], mode, false)
    return
  }
  // Zoom changes the band and which names fit. Re-place the rooms already
  // loaded so names appear and disappear during the zoom, not after a query.
  if (!requery && view.__audiomRoomFeatures) {
    await drawAudiomLabels(jimuMapView, placeRoomFeatures(view, level), mode, true)
    return
  }
  const token = claimLabelDraw(view)
  const live = await labelsFromMap(jimuMapView, level)
  if (!labelDrawCurrent(view, token) || live == null) return
  await drawAudiomLabels(jimuMapView, live, mode, showLabels)
}

function bindLabelZoom (
  jimuMapView: SnapshotMapView | undefined,
  redraw: (requery: boolean) => void
): void {
  const view = labelView(jimuMapView)
  if (!view?.watch) return
  view.__audiomLabelRedraw = redraw
  // Rebind every paint. A watch requested before the view can notify never
  // fires again, which left the names stuck at the zoom they were drawn at.
  view.__audiomLabelZoom?.remove?.()
  let timer = 0
  let requery = false
  const schedule = (nextRequery: boolean) => {
    requery = requery || nextRequery
    window.clearTimeout(timer)
    timer = window.setTimeout(() => {
      const query = requery
      requery = false
      view.__audiomLabelRedraw?.(query)
    }, 60)
  }
  const zoomHandle = view.watch('zoom', () => schedule(false))
  // A step recenters without changing zoom. Re-querying every room on that
  // settle is what froze the next move. Query only when the zoom changed.
  let queriedZoom = view.zoom
  const stillHandle = view.watch('stationary', (value: unknown) => {
    if (!value || view.zoom === queriedZoom) return
    queriedZoom = view.zoom
    schedule(true)
  })
  // The eye can move without a zoom. Names follow the layer that is visible
  // now, not the one that was visible when the last query started.
  const visibleHandles: Array<{ remove?: () => void }> = []
  view.map?.allLayers?.forEach((layer) => {
    if (!layer || layer.id === AUDIOM_LABEL_LAYER_ID || layer.id === AUDIOM_AVATAR_LAYER_ID) return
    if (typeof layer.watch !== 'function') return
    visibleHandles.push(layer.watch('visible', () => requestLabelRepaint(view)))
  })
  // The first extent is not the settled view. Place again once it is.
  // Rebinding the zoom watch must not cancel these.
  if (!view.__audiomLabelLater) {
    view.__audiomLabelLater = true
    ;[1000, 3000].forEach((delay) => {
      window.setTimeout(() => view.__audiomLabelRedraw?.(false), delay)
    })
  }
  view.__audiomLabelZoom = {
    remove: () => {
      window.clearTimeout(timer)
      zoomHandle?.remove?.()
      stillHandle?.remove?.()
      visibleHandles.forEach((handle) => handle.remove?.())
    }
  }
}

function clearLabelZoom (jimuMapView: SnapshotMapView | undefined): void {
  const view = labelView(jimuMapView)
  view?.__audiomLabelZoom?.remove?.()
  if (view) {
    window.clearTimeout(view.__audiomLabelRepaintTimer || 0)
    view.__audiomLabelZoom = undefined
    view.__audiomLabelRedraw = undefined
    view.__audiomLabelRepaintTimer = undefined
  }
}

/** Geographic point. A plain spatial reference is what MapView.toScreen projects. */
function pointForView (
  Point: new (properties: unknown) => unknown,
  longitude: number,
  latitude: number
): unknown {
  return new Point({
    longitude,
    latitude,
    spatialReference: { wkid: Wkid.Wgs84 }
  })
}

function screenPoint (
  view: LabelZoomView,
  longitude: number,
  latitude: number
): { x: number, y: number } | null | undefined {
  // MapView.toScreen of a plain point returns longitude*100 until the view
  // has been moved, which culled every room. The extent is already in the
  // view's projection, so map that instead.
  const extent = view.extent
  const width = view.width
  const height = view.height
  if (
    extent && typeof extent.xmin === 'number' && typeof extent.xmax === 'number' &&
    typeof extent.ymin === 'number' && typeof extent.ymax === 'number' &&
    typeof width === 'number' && typeof height === 'number' &&
    extent.xmax !== extent.xmin && extent.ymax !== extent.ymin &&
    !view.rotation
  ) {
    const mercator = Math.abs(extent.xmin) > 180 || Math.abs(extent.xmax) > 180
    const projected = mercator ? lonLatToWebMercator(longitude, latitude) : { x: longitude, y: latitude }
    return {
      x: (projected.x - extent.xmin) / (extent.xmax - extent.xmin) * width,
      y: (extent.ymax - projected.y) / (extent.ymax - extent.ymin) * height
    }
  }
  return view.toScreen?.({
    x: longitude,
    y: latitude,
    spatialReference: { wkid: Wkid.Wgs84 }
  })
}

function mapPoint (view: LabelZoomView, longitude: number, latitude: number): { x: number, y: number } | null {
  const extent = view.extent
  if (!extent || typeof extent.xmin !== 'number' || typeof extent.ymin !== 'number') return null
  const mercator = Math.abs(extent.xmin) > 180 || Math.abs(extent.xmax || 0) > 180
  return mercator ? lonLatToWebMercator(longitude, latitude) : {
    x: longitude,
    y: latitude
  }
}

function insideExtent (view: LabelZoomView, longitude: number, latitude: number): boolean {
  const extent = view.extent
  const point = mapPoint(view, longitude, latitude)
  if (!extent || !point || typeof extent.xmin !== 'number' || typeof extent.xmax !== 'number') return false
  if (typeof extent.ymin !== 'number' || typeof extent.ymax !== 'number') return false
  return point.x >= extent.xmin && point.x <= extent.xmax && point.y >= extent.ymin && point.y <= extent.ymax
}

function thinLabelsForView (
  view: LabelZoomView | undefined,
  specs: readonly LabelGraphicSpec[]
): LabelGraphicSpec[] | null {
  if (!view?.toScreen) return specs.filter((spec) => spec.allowOverlap !== false)
  const width = view.width
  const height = view.height
  const screened: ScreenLabel[] = []
  for (const spec of specs) {
    const screen = screenPoint(view, spec.x, spec.y)
    if (!screen || !Number.isFinite(screen.x) || !Number.isFinite(screen.y)) continue
    if (typeof width === 'number' && typeof height === 'number') {
      if (screen.x < -40 || screen.y < -40 || screen.x > width + 40 || screen.y > height + 40) continue
    }
    screened.push({ ...spec, screenX: screen.x, screenY: screen.y })
  }
  // A room inside the extent that does not land on the canvas means the
  // screen mapping is not ready. Do not wipe names on that paint.
  const waiting = specs.some((spec) => insideExtent(view, spec.x, spec.y)) && !screened.length
  if (waiting && (view.__audiomScreenTries || 0) < 40) {
    view.__audiomScreenTries = (view.__audiomScreenTries || 0) + 1
    setTimeout(() => view.__audiomLabelRedraw?.(false), 300)
    return null
  }
  if (screened.length) view.__audiomScreenTries = 0
  return thinLabels(screened)
}

function styleFromEmbed (specs: readonly LabelGraphicSpec[], zoom: number, mode: string): LabelGraphicSpec[] {
  if (!Number.isFinite(zoom)) return []
  const styled: LabelGraphicSpec[] = []
  for (const spec of specs) {
    const properties = spec.properties || { name: spec.text }
    const embed = labelStyle(properties, zoom, mode as Parameters<typeof labelStyle>[2])
    if (!embed) continue
    styled.push({
      ...spec,
      text: embed.text,
      priority: embed.priority,
      size: embed.size,
      padding: embed.padding,
      color: embed.color,
      haloColor: embed.haloColor,
      haloSize: embed.haloSize,
      fontFamily: embed.fontFamily,
      allowOverlap: embed.allowOverlap
    })
  }
  return styled
}

function findDrawLayer (map: LabelDrawMap, id: string): LabelDrawLayer | undefined {
  let found: LabelDrawLayer | undefined
  const visit = (layer: LabelDrawLayer) => {
    if (layer.id === id) found = layer
  }
  map.allLayers?.forEach(visit)
  if (!found) map.layers?.forEach?.(visit)
  return found
}

/**
 * Draw room names as text graphics. labelingInfo on the feature layer did
 * not produce pixels, so this layer is the overlay the embed already shows.
 */
async function drawAudiomLabels (
  jimuMapView: SnapshotMapView | undefined,
  specs: readonly LabelGraphicSpec[],
  mode: VectorStyleMode,
  showLabels: boolean
): Promise<void> {
  const map = labelMap(jimuMapView)
  if (!map) return
  let loaded: unknown[]
  try {
    const jimu = await import('jimu-core')
    loaded = await jimu.loadArcGISJSAPIModules([
      'esri/layers/GraphicsLayer',
      'esri/Graphic',
      'esri/geometry/Point',
      'esri/symbols/TextSymbol',
      'esri/geometry/SpatialReference'
    ]) as unknown[]
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('Audiom labels skipped, text modules did not load', error)
    return
  }
  const GraphicsLayer = loaded[0] as (new (properties: unknown) => LabelDrawLayer) | undefined
  const Graphic = loaded[1] as (new (properties: unknown) => unknown) | undefined
  const Point = loaded[2] as (new (properties: unknown) => unknown) | undefined
  const TextSymbol = loaded[3] as (new (properties: unknown) => unknown) | undefined
  const SpatialReference = loaded[4] as (new (properties: unknown) => unknown) | undefined
  if (!GraphicsLayer || !Graphic || !Point || !TextSymbol || !SpatialReference) {
    // eslint-disable-next-line no-console
    console.error('Audiom labels skipped, text modules did not load')
    return
  }
  const zoom = readLabelZoom(jimuMapView)
  const styled = !showLabels || !specs.length ? [] : styleFromEmbed(specs, zoom, mode)
  const placed = thinLabelsForView(labelView(jimuMapView), styled)
  if (placed == null) return
  const graphics = placed.map((spec) => new Graphic({
    geometry: pointForView(Point, spec.x, spec.y),
    symbol: new TextSymbol({
      ...labelSymbolPaint(mode, spec.text, spec.size),
      color: spec.color,
      haloColor: spec.haloColor,
      haloSize: spec.haloSize,
      font: {
        size: spec.size ?? 12,
        family: spec.fontFamily || 'Arial',
        weight: 'normal'
      }
    }),
    attributes: { audiomLabel: true }
  }))
  // view.graphics draws above every layer, including a basemap reference
  // overlay that would cover a feature-layer label.
  const screen = labelScreen(jimuMapView)
  if (screen?.add && screen.remove && screen.forEach) {
    const stale: LabelScreenGraphic[] = []
    screen.forEach((graphic) => {
      if (graphic.attributes?.audiomLabel) stale.push(graphic)
    })
    stale.forEach((graphic) => screen.remove?.(graphic))
    graphics.forEach((graphic) => screen.add?.(graphic))
    return
  }
  let layer = findDrawLayer(map, AUDIOM_LABEL_LAYER_ID)
  if (!layer) {
    layer = new GraphicsLayer({
      id: AUDIOM_LABEL_LAYER_ID,
      title: 'Audiom labels',
      listMode: 'hide',
      legendEnabled: false
    })
    if (map.layers?.add) map.layers.add(layer)
    else map.add?.(layer)
  }
  layer.visible = showLabels
  layer.removeAll?.()
  if (layer.addMany) layer.addMany(graphics)
  else graphics.forEach((graphic) => layer?.add?.(graphic))
  const avatar = findDrawLayer(map, AUDIOM_AVATAR_LAYER_ID)
  const length = map.layers?.length
  if (avatar && map.layers?.reorder && typeof length === 'number') {
    map.layers.reorder(avatar, Math.max(0, length - 1))
  }
}

function removeAudiomLabels (jimuMapView: SnapshotMapView | undefined): void {
  clearLabelZoom(jimuMapView)
  const screen = labelScreen(jimuMapView)
  if (screen?.forEach && screen.remove) {
    const stale: LabelScreenGraphic[] = []
    screen.forEach((graphic) => {
      if (graphic.attributes?.audiomLabel) stale.push(graphic)
    })
    stale.forEach((graphic) => screen.remove?.(graphic))
  }
  const map = labelMap(jimuMapView)
  if (!map) return
  const layer = findDrawLayer(map, AUDIOM_LABEL_LAYER_ID)
  if (!layer) return
  layer.removeAll?.()
  map.layers?.remove?.(layer)
  map.remove?.(layer)
  layer.destroy?.()
}

/** Put each painted layer's host renderer and labeling back. */
export function restoreAudiomStyles (jimuMapView: SnapshotMapView | undefined): void {
  const layers = jimuMapView?.view?.map?.allLayers || jimuMapView?.map?.allLayers
  layers?.forEach((layer) => {
    restoreAudiomSymbols(layer as SymbolLayer)
    restoreAudiomLabels(layer as LabelLayer)
  })
  removeAudiomLabels(jimuMapView)
}

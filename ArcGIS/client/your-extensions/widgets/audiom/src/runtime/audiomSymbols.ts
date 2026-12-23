/**
 * Paint Audiom's rule outputs onto the Esri layers that are already on the map.
 * Colors, widths, opacity, dashes, and patterns come from feature attributes.
 * Room names are Esri labeling on those same layers, the text the embedded
 * MapLibre map draws with buildLabelLayers. This file does not evaluate rules
 * and does not draw a second map.
 *
 * Pattern bitmaps are the canonical tiles in patternTiles.ts, kept in step
 * with Audiom-Front-End/src/runtime/patternTiles.ts.
 */
import { AUDIOM_NAVY as NAVY } from './chrome'
import {
  PATTERN_TOKENS,
  patternTileUrl as canonicalPatternTileUrl,
  patternToken as canonicalPatternToken
} from './patternTiles'
import { geometryKind, resolveVectorAppearance, type AppearanceGeometry } from './vectorAppearance'

export { patternLegend } from './patternTiles'

export interface SymbolFeature {
  attributes?: Record<string, unknown>
  symbol?: unknown
}

export interface SymbolLayer {
  id?: string
  title?: string
  type?: string
  geometryType?: string
  objectIdField?: string
  /** Host eye. Off means the layer is in the legend but not drawn. */
  visible?: boolean
  /** Service column used as the spoken title. Not a category. */
  displayField?: string
  /** Service subtype column. The snapshot copies a short value into ruleType. */
  typeIdField?: string
  /** Host and Audiom renderers. `kind` is a test double; Esri uses `type`. */
  renderer?: { type?: string, kind?: string, symbol?: unknown }
  /** Published filter. A geographic clause is not an indoor floor. */
  definitionExpression?: string | null
  /** Service drawing. Class breaks on a missing field erase this choropleth. */
  sourceJSON?: { drawingInfo?: { renderer?: { type?: string } } }
  /** Furthest scale the service draws. 0 means no limit. */
  minScale?: number
  /** Columns the layer view keeps. A class-breaks field missing here draws nothing. */
  outFields?: string[] | null
  refresh?: () => void
  /** Host renderer captured the first time Audiom paints this layer. */
  __audiomOriginalRenderer?: { type?: string } | unknown
  /** Distinct category values already read for this filter. */
  __audiomPresentationCatalog?: { field: string, where: string, values: string[] }
  /** Renderer Audiom assigned. A visibility toggle must put this back, not build another. */
  __audiomRenderer?: unknown
  /** Paint inputs of `__audiomRenderer`. The same inputs must not build a new one. */
  __audiomPaintSignature?: string
  /** True once a renderer watch is holding `__audiomRenderer` in place. */
  __audiomRendererGuard?: boolean
}

/** Esri field list. A Collection has forEach; tests pass an array. */
export type LabelFieldList = ArrayLike<{ name?: string }> & {
  forEach?: (fn: (field: { name?: string }) => void) => void
}

export interface LabelLayer {
  geometryType?: string
  fields?: LabelFieldList
  displayField?: string
  labelingInfo?: unknown
  labelsVisible?: boolean
  /** Floor catalog. The rules file excludes Level, so it must not be labeled. */
  floorCatalog?: boolean
  /** Host labeling captured the first time Audiom touches this layer. */
  __audiomLabelState?: {
    labelingInfo: unknown
    labelsVisible: boolean | undefined
  }
}

export interface SymbolModules {
  SimpleFillSymbol: new (properties: unknown) => unknown
  SimpleLineSymbol: new (properties: unknown) => unknown
  SimpleMarkerSymbol: new (properties: unknown) => unknown
  UniqueValueRenderer: (new (properties: unknown) => unknown) & {
    fromJSON?: (json: unknown) => unknown
  }
  ClassBreaksRenderer?: (new (properties: unknown) => unknown) & {
    fromJSON?: (json: unknown) => unknown
  }
  PictureFillSymbol?: new (properties: unknown) => unknown
  SimpleRenderer?: new (properties: unknown) => unknown
}

/** How the legend asks the map to draw a statistic. Values match the Front-End store. */
export enum VectorStyleMode {
  Colors = 'colors',
  Patterns = 'patterns',
  Both = 'both',
  None = 'none',
  Hidden = 'hidden'
}

const DEFAULT_FILL = '#7bbf75'
const DEFAULT_GREY = '#b0b0b0'
/** The embed's fill when Show Colors and Show Patterns are both off. */
const NONE_FILL = '#9ca3af'
const NONE_STROKE = '#202020'
const STYLE_FIELD = 'audiomStyle'

/**
 * Five-stop LCH samples of heatmap-utils gradientStartEnd. One ramp per
 * statistic, in the same order the website scaleOrdinal uses.
 */
const HEATMAP_RAMPS = [
  ['#edf8fb', '#a4cde8', '#779bd7', '#7563b7', '#810f7c'],
  ['#fafa6e', '#86d780', '#23aa8f', '#007882', '#2a4858'],
  ['#fef0d9', '#eab89b', '#d77c77', '#b53e6f', '#7a0177'],
  ['#ffffcc', '#f6be8e', '#e17a7c', '#aa4488', '#253494'],
  ['#ecfed7', '#d1c290', '#b9845d', '#994644', '#6a013b']
]

export interface HeatmapPaint {
  field: string
  breaks: number[]
  /** Full-layer min and max. Class breaks must cover these, not the page. */
  min: number
  max: number
  paletteIndex: number
}

function colorOf (value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value : fallback
}

function numberOf (value: unknown, fallback: number): number {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN
  return Number.isFinite(parsed) ? parsed : fallback
}

/**
 * The embed's fill layer multiplies opacity by this when colors and patterns
 * are both on (`styleHooks`). A missing authored opacity is 1, so both mode
 * is 0.8. Colors-only uses the authored value.
 */
export const BOTH_FILL_FACTOR = 0.8

export function fillOpacityFor (mode: VectorStyleMode, authored: unknown): number {
  const base = Math.max(0, Math.min(1, numberOf(authored, 1)))
  return mode === VectorStyleMode.Both ? base * BOTH_FILL_FACTOR : base
}

/** Esri color with alpha. fill-opacity is 0-1; missing means opaque. */
export function colorWithOpacity (hex: string, opacity: unknown): string | number[] {
  const alpha = numberOf(opacity, 1)
  if (alpha >= 1) return hex
  const clamped = Math.max(0, Math.min(1, alpha))
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!match) return hex
  const value = Number.parseInt(match[1], 16)
  return [
    (value >> 16) & 255,
    (value >> 8) & 255,
    value & 255,
    Math.round(clamped * 255)
  ]
}

function dashStyle (value: unknown): 'solid' | 'dash' | 'dot' | 'dash-dot' {
  if (value == null || value === '' || value === 'none') return 'solid'
  const text = Array.isArray(value) ? value.join(',') : String(value)
  if (!text || text === '0' || text === 'none') return 'solid'
  const first = Number(text.split(/[,\s]+/)[0])
  if (Number.isFinite(first) && first > 0 && first < 1) return 'dot'
  if (/dot/i.test(text)) return 'dot'
  return 'dash'
}

function hasPattern (attributes: Record<string, unknown> | undefined): boolean {
  return attributes?.['fill-pattern'] != null && attributes['fill-pattern'] !== ''
}

export function styleKey (attributes: Record<string, unknown> | undefined): string {
  const fill = colorOf(attributes?.fill, '')
  const stroke = colorOf(attributes?.stroke, '')
  const width = numberOf(attributes?.['stroke-width'], 0)
  const opacity = numberOf(attributes?.['fill-opacity'], 1)
  const dash = attributes?.['stroke-dasharray'] == null ? '' : String(attributes['stroke-dasharray'])
  const pattern = hasPattern(attributes) ? canonicalPatternToken(attributes?.['fill-pattern']) : ''
  return `${fill}|${stroke}|${width}|${opacity}|${dash}|${pattern}`
}

function outlineFor (
  modules: SymbolModules,
  attributes: Record<string, unknown> | undefined,
  widthFallback: number
): unknown {
  return new modules.SimpleLineSymbol({
    color: colorOf(attributes?.stroke, NAVY),
    width: numberOf(attributes?.['stroke-width'], widthFallback),
    style: dashStyle(attributes?.['stroke-dasharray'])
  })
}

/**
 * One Esri symbol for one Audiom style bag.
 * vectorStyleMode mirrors the Front-End: patterns suppress fill color when a
 * pattern is present; none/hidden leave the feature unstyled.
 */
export function symbolFor (
  modules: SymbolModules,
  geometryType: string | undefined,
  attributes: Record<string, unknown> | undefined,
  mode: VectorStyleMode = VectorStyleMode.Both
): unknown | null {
  if (mode === VectorStyleMode.None || mode === VectorStyleMode.Hidden) return null
  const showColor = mode === VectorStyleMode.Colors || mode === VectorStyleMode.Both
  const showPattern = mode === VectorStyleMode.Patterns || mode === VectorStyleMode.Both
  const fill = colorOf(attributes?.fill, DEFAULT_FILL)
  const opacity = fillOpacityFor(mode, attributes?.['fill-opacity'])
  const patterned = showPattern && hasPattern(attributes)
  const outline = outlineFor(modules, attributes, geometryType === 'polyline' ? 2 : 1.5)

  if (geometryType === 'polyline') {
    return new modules.SimpleLineSymbol({
      color: colorOf(attributes?.stroke, showColor ? colorOf(attributes?.fill, NAVY) : NAVY),
      width: numberOf(attributes?.['stroke-width'], 2),
      style: dashStyle(attributes?.['stroke-dasharray'])
    })
  }
  if (geometryType === 'point' || geometryType === 'multipoint') {
    return new modules.SimpleMarkerSymbol({
      color: showColor ? colorWithOpacity(fill, opacity) : NAVY,
      size: 10,
      outline
    })
  }
  if (patterned && modules.PictureFillSymbol) {
    // PictureFillSymbol paints the bitmap instead of the fill. Bake the band
    // color into the tile so both mode shows the color and the pattern.
    return new modules.PictureFillSymbol({
      url: canonicalPatternTileUrl(attributes?.['fill-pattern'], 16, showColor ? fill : undefined, showColor ? opacity : undefined),
      width: 16,
      height: 16,
      outline
    })
  }
  return new modules.SimpleFillSymbol({
    color: showColor ? colorWithOpacity(fill, opacity) : [0, 0, 0, 0],
    outline,
    style: 'solid'
  })
}

function featureIsStyled (attributes: Record<string, unknown>): boolean {
  return attributes.fill != null ||
    attributes.stroke != null ||
    attributes['fill-pattern'] != null ||
    attributes['stroke-width'] != null ||
    attributes['fill-opacity'] != null ||
    attributes['stroke-dasharray'] != null
}

const CATEGORY_FIELDS = [
  'USE_TYPE', 'use_type', 'amenity', 'category', 'class', 'fclass', 'landuse',
  'TYPE', 'type', 'RuleType'
]

const STYLE_OUTPUTS = new Set([
  'fill', 'stroke', 'stroke-width', 'fill-pattern', 'fill-opacity',
  'stroke-opacity', 'stroke-dasharray', 'ruleName', 'ruleNamePlural',
  'ruleType', 'passable', 'width', 'audiomStyle'
])

function isIdentityField (field: string): boolean {
  const key = field.toLowerCase()
  return key === 'objectid' || key === 'fid' || key === 'globalid' ||
    key === 'name' || key === 'title' || key === 'label' || key.endsWith('_id')
}

/**
 * A service field that already explains the rule styles, such as USE_TYPE.
 * Painting that field colors the whole layer, not only the queried page.
 */
function styleCategoryField (features: SymbolFeature[]): string | null {
  const styled = features.filter((feature) => featureIsStyled(feature.attributes || {}))
  if (!styled.length) return null
  const names = new Set<string>()
  for (const feature of styled) {
    for (const key of Object.keys(feature.attributes || {})) names.add(key)
  }
  const ordered = [
    ...CATEGORY_FIELDS.filter((name) => names.has(name)),
    ...[...names].filter((name) => !CATEGORY_FIELDS.includes(name))
  ]
  for (const field of ordered) {
    if (isIdentityField(field) || STYLE_OUTPUTS.has(field)) continue
    const groups = new Map<string, string>()
    let ok = true
    for (const feature of styled) {
      const value = feature.attributes?.[field]
      if (typeof value !== 'string' || !value.trim()) {
        ok = false
        break
      }
      const key = styleKey(feature.attributes)
      const previous = groups.get(value)
      if (previous !== undefined && previous !== key) {
        ok = false
        break
      }
      groups.set(value, key)
    }
    if (!ok || !groups.size) continue
    // A preferred column such as USE_TYPE is the category even when the page
    // happens to hold one feature of each type. Other columns that are unique
    // per feature are names, not styles.
    const preferred = CATEGORY_FIELDS.includes(field)
    if (!preferred && styled.length > 1 && groups.size >= styled.length) continue
    return field
  }
  return null
}

function categoryRenderer (
  modules: SymbolModules,
  geometryType: string | undefined,
  features: SymbolFeature[],
  mode: VectorStyleMode
): unknown | null {
  const field = styleCategoryField(features)
  if (!field) return null
  const groups = new Map<string, Record<string, unknown>>()
  for (const feature of features) {
    const attributes = feature.attributes || {}
    if (!featureIsStyled(attributes)) continue
    const value = attributes[field]
    if (typeof value !== 'string' || !value.trim() || groups.has(value)) continue
    groups.set(value, attributes)
  }
  if (!groups.size) return null
  const uniqueValueInfos = [...groups.entries()].map(([value, attributes]) => ({
    value,
    symbol: symbolFor(modules, geometryType, attributes, mode)
  })).filter((info) => info.symbol != null)
  if (!uniqueValueInfos.length) return null
  const defaultSymbol = symbolFor(modules, geometryType, {
    fill: DEFAULT_GREY,
    stroke: NAVY,
    'stroke-width': 1
  }, mode)
  return new modules.UniqueValueRenderer({
    field,
    uniqueValueInfos,
    ...(defaultSymbol ? { defaultSymbol } : {})
  })
}

function arcadeLiteral (value: string): string {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
}

/**
 * Match features by object id. Writing audiomStyle onto the queried copies
 * does not add that field to the service, so a field renderer paints nothing.
 */
function styleExpression (
  field: string,
  pairs: Array<{ id: string, key: string }>
): string {
  const lines = pairs.map((pair) =>
    `if (${field} == ${arcadeLiteral(pair.id)}) { return ${arcadeLiteral(pair.key)}; }`
  )
  return `${lines.join('\n')}\nreturn null;`
}

function objectIdOf (feature: SymbolFeature, field: string): string | null {
  const attributes = feature.attributes || {}
  const value = attributes[field] ?? attributes.OBJECTID ?? attributes.objectid
  return value == null ? null : String(value)
}

function finiteNumber (value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return null
}

const BANDS = HEATMAP_RAMPS[0].length

/** Equal-width thresholds between a known min and max. Same edges as the legend. */
export function equalIntervalBreaks (values: number[]): number[] {
  const finite = values.filter((value) => Number.isFinite(value))
  if (finite.length < 2) return []
  return breaksBetween(Math.min(...finite), Math.max(...finite))
}

function breaksBetween (low: number, high: number): number[] {
  if (!Number.isFinite(low) || !Number.isFinite(high) || low === high) return []
  const step = (high - low) / BANDS
  return Array.from({ length: BANDS - 1 }, (_, index) => low + step * (index + 1))
}

function paletteIndexFor (
  requested?: number
): number {
  // The dropdown index. Missing means the first statistic, which is ramp 0.
  if (requested == null || !Number.isFinite(requested)) return 0
  return ((requested % HEATMAP_RAMPS.length) + HEATMAP_RAMPS.length) % HEATMAP_RAMPS.length
}

/** An identifier or a shape measure is not the heatmap statistic. */
function isHeatmapMeasure (key: string): boolean {
  if (key === STYLE_FIELD) return false
  const name = key.toLowerCase()
  if (name === 'objectid' || name === 'fid' || name === 'geoid' || name === 'geoid10') return false
  if (name.endsWith('id') || name.endsWith('_id')) return false
  if (name === 'aland' || name === 'awater' || name.includes('shape__')) return false
  return true
}

/**
 * A varying numeric column. When field is set, only that column is used.
 * Extent is the service min/max when the snapshot has it, else the page.
 */
export function heatmapField (
  features: SymbolFeature[],
  field?: string,
  extents?: Record<string, { min: number, max: number }>,
  paletteIndex?: number
): HeatmapPaint | null {
  const columns = new Map<string, number[]>()
  for (const feature of features) {
    const attributes = feature.attributes || {}
    for (const [key, value] of Object.entries(attributes)) {
      if (field && key !== field) continue
      // GEOID is a tract id. Painting it makes every island one hatch.
      // The weather map colors a real category; a heatmap colors a measure.
      if (!field && !isHeatmapMeasure(key)) continue
      const parsed = finiteNumber(value)
      if (parsed == null) continue
      const column = columns.get(key) || []
      column.push(parsed)
      columns.set(key, column)
    }
  }
  let best: HeatmapPaint | null = null
  let bestRank = Number.POSITIVE_INFINITY
  columns.forEach((values, name) => {
    // Total population, not the first race column in the attribute bag.
    const rank = field ? 0 : (/001E$/i.test(name) ? 0 : /E$/i.test(name) ? 1 : 2)
    if (best && rank >= bestRank) return
    const extent = extents?.[name]
    const pageMin = Math.min(...values)
    const pageMax = Math.max(...values)
    const extentMin = extent && Number.isFinite(extent.min) ? extent.min : pageMin
    const extentMax = extent && Number.isFinite(extent.max) ? extent.max : pageMax
    // A service extent that does not vary still leaves the page uncolored.
    // Use the page when that is the range that actually changes.
    const min = extentMin === extentMax && pageMin !== pageMax ? pageMin : extentMin
    const max = extentMin === extentMax && pageMin !== pageMax ? pageMax : extentMax
    const breaks = breaksBetween(min, max)
    if (!breaks.length) return
    bestRank = rank
    best = {
      field: name,
      breaks,
      min,
      max,
      paletteIndex: paletteIndexFor(paletteIndex)
    }
  })
  return best
}

function heatmapAttributes (paint: HeatmapPaint, value: number, mode: VectorStyleMode): Record<string, unknown> {
  let band = 0
  while (band < paint.breaks.length && value >= paint.breaks[band]) band += 1
  const colors = HEATMAP_RAMPS[paint.paletteIndex] || HEATMAP_RAMPS[0]
  const showColor = mode === VectorStyleMode.Colors || mode === VectorStyleMode.Both
  const showPattern = mode === VectorStyleMode.Patterns || mode === VectorStyleMode.Both
  const attributes: Record<string, unknown> = {
    fill: showColor ? colors[Math.min(band, colors.length - 1)] : '#ffffff',
    stroke: NAVY,
    'stroke-width': 1
  }
  if (showPattern) attributes['fill-pattern'] = PATTERN_TOKENS[Math.min(band, PATTERN_TOKENS.length - 1)]
  return attributes
}

/**
 * Color the service field directly. Esri reads the field on each feature, so
 * this does not depend on object ids from a query copy.
 */
function classBreaksFor (
  modules: SymbolModules,
  geometryType: string | undefined,
  paint: HeatmapPaint,
  mode: VectorStyleMode
): unknown | null {
  if (!modules.ClassBreaksRenderer) return null
  const colors = HEATMAP_RAMPS[paint.paletteIndex] || HEATMAP_RAMPS[0]
  const classBreakInfos = colors.map((_, band) => {
    // Open the ends. A closed max equal to the service max drops that value,
    // and a page min above the service min drops every plot below the page.
    const minValue = band === 0 ? Number.NEGATIVE_INFINITY : paint.breaks[band - 1]
    const maxValue = band === colors.length - 1 ? Number.POSITIVE_INFINITY : paint.breaks[band]
    return {
      minValue,
      maxValue,
      symbol: symbolFor(modules, geometryType, heatmapAttributes(paint, band === 0 ? paint.min : minValue, mode), mode)
    }
  }).filter((info) => info.symbol != null)
  if (classBreakInfos.length !== colors.length) return null
  return new modules.ClassBreaksRenderer({
    field: paint.field,
    classBreakInfos
  })
}

/**
 * Census and other filtered choropleths publish a unique-value renderer
 * plus a geographic where clause. Covering that reloads national tiles and
 * leaves holes in the islands. A floor clause is not that choropleth.
 */
function geographicFilter (layer: SymbolLayer): boolean {
  const expression = layer.definitionExpression
  if (typeof expression !== 'string' || !expression.trim()) return false
  return !/level|floor/i.test(expression)
}

function serviceDrawing (layer: SymbolLayer): { type?: string } | null {
  const drawing = layer.sourceJSON?.drawingInfo?.renderer
  return drawing && typeof drawing === 'object' ? drawing : null
}

function serviceChoropleth (layer: SymbolLayer): boolean {
  const type = serviceDrawing(layer)?.type
  return type === 'uniqueValue' || type === 'unique-value' ||
    type === 'classBreaks' || type === 'class-breaks'
}

function keepHostThematic (layer: SymbolLayer): boolean {
  const host = (layer.__audiomOriginalRenderer ?? layer.renderer) as { type?: string } | undefined
  const type = host?.type
  if (type !== 'unique-value' && type !== 'class-breaks') return false
  return geographicFilter(layer)
}

function liftPublishedScale (layer: SymbolLayer): void {
  if (typeof layer.minScale === 'number' && layer.minScale > 0) layer.minScale = 0
}

function releaseHeldRenderer (layer: SymbolLayer): void {
  layer.__audiomRenderer = undefined
  layer.__audiomPaintSignature = undefined
}

/**
 * Neither toggle is on. The embed draws a flat grey fill and no pattern.
 * Returning without assigning leaves the last picture-fill on screen.
 */
function assignUnstyledRenderer (
  layer: SymbolLayer,
  modules: SymbolModules,
  hidden: boolean
): boolean {
  const color = hidden ? [0, 0, 0, 0] : NONE_FILL
  const stroke = hidden ? [0, 0, 0, 0] : NONE_STROKE
  const width = hidden ? 0 : 1
  const outline = new modules.SimpleLineSymbol({ color: stroke, width })
  const geometry = layer.geometryType
  const symbol = geometry === 'polyline'
    ? new modules.SimpleLineSymbol({ color: stroke, width: hidden ? 0 : 3 })
    : geometry === 'point' || geometry === 'multipoint'
      ? new modules.SimpleMarkerSymbol({ color, size: hidden ? 0 : 8, outline })
      : new modules.SimpleFillSymbol({ color, outline, style: 'solid' })
  releaseHeldRenderer(layer)
  if (layer.__audiomOriginalRenderer === undefined) {
    layer.__audiomOriginalRenderer = layer.renderer
  }
  const renderer = modules.SimpleRenderer
    ? new modules.SimpleRenderer({ symbol })
    : { type: 'simple', symbol }
  layer.renderer = renderer as SymbolLayer['renderer']
  return true
}

/**
 * Class breaks on a column the feature tiles do not carry draw nothing.
 * The service drawing does. Prefer a renderer object Audiom saved; otherwise
 * rebuild the published drawing. A plain constructor call drops the symbols.
 */
function restoreServiceChoropleth (layer: SymbolLayer, modules: SymbolModules): boolean {
  const drawing = serviceDrawing(layer)
  if (!drawing) return false
  const publishedBreaks = drawing.type === 'classBreaks' || drawing.type === 'class-breaks'
  const ctor = publishedBreaks ? modules.ClassBreaksRenderer : modules.UniqueValueRenderer
  if (typeof ctor?.fromJSON !== 'function') return false
  releaseHeldRenderer(layer)
  layer.renderer = ctor.fromJSON(drawing) as SymbolLayer['renderer']
  delete layer.__audiomOriginalRenderer
  return true
}

/**
 * A filtered heatmap already has a choropleth. Do not cover it, and do not
 * keep a class-breaks paint that blanked it. A geographic filter is drawn
 * at every zoom: the published minScale hides the tracts on a state view.
 */
export function preserveServiceChoropleth (
  layer: SymbolLayer | null | undefined,
  modules?: SymbolModules
): boolean {
  if (!layer || (!geographicFilter(layer) && !serviceChoropleth(layer))) return false
  const current = layer.renderer?.type
  const held = (layer.__audiomRenderer as { type?: string } | undefined)?.type
  if (current === 'class-breaks' || held === 'class-breaks') releaseHeldRenderer(layer)
  if (geographicFilter(layer)) liftPublishedScale(layer)
  if (current !== 'class-breaks') return true
  const saved = layer.__audiomOriginalRenderer as { type?: string } | undefined
  if (saved?.type === 'unique-value' || saved?.type === 'class-breaks') {
    layer.renderer = saved as SymbolLayer['renderer']
    delete layer.__audiomOriginalRenderer
    return true
  }
  if (modules) restoreServiceChoropleth(layer, modules)
  return true
}

function restoreHostRenderer (layer: SymbolLayer): void {
  const host = layer.__audiomOriginalRenderer
  if (host == null) return
  layer.renderer = host as SymbolLayer['renderer']
  delete layer.__audiomOriginalRenderer
}

const SHORT_CATEGORY_FIELDS = [
  'ruleType', 'RuleType', 'type', 'Type', 'TYPE', 'category', 'Category',
  'CATEGORY', 'class', 'Class', 'CLASS', 'fclass', 'amenity', 'Amenity',
  'landuse', 'Landuse', 'LANDUSE'
]

const PRESENTATION_NAME_FIELDS = [
  'name', 'Name', 'NAME', 'NAME_LONG', 'title', 'Title', 'TITLE', 'Event', 'ZONE', 'Zone'
]

function textOf (value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * The short type column the snapshot copies into ruleType. A title with
 * spaces is a name, not a category. Skipping the display field matches that.
 */
function shortCategoryField (
  attributes: Record<string, unknown>,
  layer: SymbolLayer
): { field: string, value: string } | null {
  const typeId = layer.typeIdField
  const fields = typeId ? [typeId, ...SHORT_CATEGORY_FIELDS] : SHORT_CATEGORY_FIELDS
  for (const field of fields) {
    if (field === layer.displayField) continue
    const value = textOf(attributes[field])
    if (!value || value.length > 40 || /\s/.test(value)) continue
    return { field, value }
  }
  return null
}

function presentationName (
  attributes: Record<string, unknown>,
  layer: SymbolLayer
): { field: string, value: string } | null {
  const fields = layer.displayField
    ? [layer.displayField, ...PRESENTATION_NAME_FIELDS]
    : PRESENTATION_NAME_FIELDS
  for (const field of fields) {
    const value = textOf(attributes[field])
    if (value) return { field, value }
  }
  return null
}

/**
 * Attributes the embed stamps before it picks a color and a pattern.
 * The queried copy does not have the snapshot's name and ruleType yet.
 */
function presentationProperties (
  attributes: Record<string, unknown>,
  layer: SymbolLayer
): { properties: Record<string, unknown>, field?: string, value?: string } {
  const properties: Record<string, unknown> = { ...attributes }
  if (properties.ruleType == null) {
    const category = shortCategoryField(attributes, layer)
    if (category) {
      properties.ruleType = category.value
      return { properties, field: category.field, value: category.value }
    }
  }
  const named = presentationName(attributes, layer)
  if (named && !textOf(properties.name) && !textOf(properties.Name) && !textOf(properties.NAME)) {
    properties.name = named.value
  }
  if (!textOf(properties.sourceName) && layer.title) properties.sourceName = layer.title
  return { properties, field: named?.field, value: named?.value }
}

export interface PresentationCatalog {
  field: string
  values: readonly string[]
}

/** The service column the embed uses to give each feature its own look. */
export function presentationField (
  layer: SymbolLayer,
  sample: Record<string, unknown> = {}
): string | undefined {
  return presentationProperties(sample, layer).field || layer.displayField
}

function assignRenderer (layer: SymbolLayer, renderer: unknown): boolean {
  if (!renderer) return false
  if (layer.__audiomOriginalRenderer === undefined) {
    layer.__audiomOriginalRenderer = layer.renderer
  }
  layer.renderer = renderer as SymbolLayer['renderer']
  return true
}

/**
 * Colors and patterns the embed stamps when a rules file did not. A simple
 * host fill is often transparent, so leaving it draws no Audiom layer. A
 * field renderer colors every feature of a known category, not only this
 * page. Anything it does not list still gets a visible symbol.
 */
function paintPresentation (
  layer: SymbolLayer & { geometryType?: string },
  modules: SymbolModules,
  features: SymbolFeature[],
  mode: VectorStyleMode,
  visualStyle: string,
  catalog?: PresentationCatalog
): boolean {
  const paintMode = mode
  const kind: AppearanceGeometry = geometryKind(layer.geometryType)
  const rows = features.map((feature) => {
    const source = presentationProperties(feature.attributes || {}, layer)
    return {
      source,
      appearance: resolveVectorAppearance(source.properties, visualStyle, kind),
      id: objectIdOf(feature, layer.objectIdField || 'OBJECTID')
    }
  })
  const fallback = resolveVectorAppearance(
    { sourceName: layer.title || 'Objects' },
    visualStyle,
    kind
  )
  const defaultSymbol = symbolFor(modules, layer.geometryType, fallback, paintMode)
  const sampled = rows.length && rows.every((row) => row.source.field && row.source.field === rows[0].source.field && row.source.value)
    ? rows[0].source.field
    : undefined
  const field = catalog?.values.length ? catalog.field : sampled
  const catalogValues = catalog && catalog.field === field ? catalog.values : undefined
  if (field && modules.UniqueValueRenderer) {
    const groups = new Map<string, Record<string, unknown>>()
    const listed = catalogValues?.length
      ? catalogValues
      : rows.map((row) => row.source.value).filter((value): value is string => Boolean(value))
    for (const value of listed) {
      if (!value || groups.has(value)) continue
      const appearance = catalogValues
        ? resolveVectorAppearance(presentationProperties({ [field]: value }, layer).properties, visualStyle, kind)
        : rows.find((row) => row.source.value === value)?.appearance
      if (appearance) groups.set(value, appearance)
    }
    const symbols = new Map<string, unknown>()
    const uniqueValueInfos = [...groups.entries()].map(([value, attributes]) => {
      const key = styleKey(attributes)
      let symbol = symbols.get(key)
      if (!symbol) {
        symbol = symbolFor(modules, layer.geometryType, attributes, paintMode)
        if (symbol) symbols.set(key, symbol)
      }
      return { value, symbol }
    }).filter((info) => info.symbol != null)
    if (uniqueValueInfos.length) {
      return assignRenderer(layer, new modules.UniqueValueRenderer({
        field,
        uniqueValueInfos,
        ...(defaultSymbol ? { defaultSymbol } : {})
      }))
    }
  }
  const keys = new Set(rows.map((row) => styleKey(row.appearance)))
  if (keys.size <= 1) {
    const symbol = symbolFor(modules, layer.geometryType, rows[0]?.appearance || fallback, paintMode)
    if (!symbol) return false
    const Renderer = modules.SimpleRenderer
    return assignRenderer(layer, Renderer ? new Renderer({ symbol }) : { type: 'simple', symbol })
  }
  const groups = new Map<string, Record<string, unknown>>()
  const pairs: Array<{ id: string, key: string }> = []
  for (const row of rows) {
    if (!row.id) continue
    const key = styleKey(row.appearance)
    if (!groups.has(key)) groups.set(key, row.appearance)
    pairs.push({ id: row.id, key })
  }
  const uniqueValueInfos = [...groups.entries()].map(([value, attributes]) => ({
    value,
    symbol: symbolFor(modules, layer.geometryType, attributes, paintMode)
  })).filter((info) => info.symbol != null)
  if (!uniqueValueInfos.length || !pairs.length || !defaultSymbol) {
    if (!defaultSymbol) return false
    const Renderer = modules.SimpleRenderer
    return assignRenderer(layer, Renderer ? new Renderer({ symbol: defaultSymbol }) : { type: 'simple', symbol: defaultSymbol })
  }
  return assignRenderer(layer, new modules.UniqueValueRenderer({
    valueExpression: styleExpression(layer.objectIdField || 'OBJECTID', pairs),
    uniqueValueInfos,
    defaultSymbol
  }))
}

/**
 * Paint Audiom style keys when they are already on the features.
 * Otherwise paint a varying numeric field with class breaks on that field.
 * Heatmap is that choropleth, not Esri's density renderer: a density
 * renderer draws nothing on polygon land-use and the layer vanishes.
 * Travel and indoor with no rules use the embed's category colors and
 * patterns. Leaving the web map renderer undrew those layers: its fill is
 * often transparent. A filtered host choropleth stays, so census tiles are
 * not reloaded. The host renderer is saved so a later heatmap paint does
 * not capture this paint as the original.
 */
export function applyAudiomSymbols (
  layer: SymbolLayer & { geometryType?: string, features?: SymbolFeature[] },
  modules: SymbolModules,
  features: SymbolFeature[] = layer.features || [],
  mode: VectorStyleMode = VectorStyleMode.Both,
  field?: string,
  extents?: Record<string, { min: number, max: number }>,
  paletteIndex?: number,
  mapType?: string,
  rulesApplied = false,
  visualStyle = '',
  catalog?: PresentationCatalog
): boolean {
  if (!layer) return false
  // Both legend toggles off. Clear the held picture-fill first, or the
  // renderer watch puts the last disabled style back.
  if (mode === VectorStyleMode.None || mode === VectorStyleMode.Hidden) {
    return assignUnstyledRenderer(layer, modules, mode === VectorStyleMode.Hidden)
  }
  // Indoor is colors only. The rules file still stamps fill-pattern, and the
  // heatmap legend can ask for patterns, but an indoor floor plan has no use
  // for those tiles.
  const type = mapType === 'standard' ? 'travel' : mapType
  const paintMode = type === 'indoor' ? VectorStyleMode.Colors : mode
  // A host heatmap renderer already draws the surface. Replacing it with
  // polygon fills would erase that draw.
  const current = layer.renderer
  if (current?.type === 'heatmap' && layer.__audiomOriginalRenderer === undefined) return false
  // Style keys win, including indoor and travel. A rules file stamps them
  // before this paint. With nothing stamped, the embed's category look is
  // painted below.
  const styled = features.filter((feature) => featureIsStyled(feature.attributes || {}))
  if (styled.length) {
    const categorized = categoryRenderer(modules, layer.geometryType, features, paintMode)
    if (categorized) {
      if (layer.__audiomOriginalRenderer === undefined) {
        layer.__audiomOriginalRenderer = layer.renderer
      }
      layer.renderer = categorized
      return true
    }
  }
  // Heatmap is the only type that paints a statistic when nothing was
  // stamped. Travel and indoor get the embed's category colors and patterns.
  // A transparent host fill draws no layer. A rules file that excluded every
  // feature must not cover those holes. A naming-only rules file must not
  // block the heatmap choropleth. Hawaii must take this path too: the host
  // unique-value fill has no pattern, which is not the weather-map paint.
  if (!styled.length && type !== 'heatmap' && keepHostThematic(layer)) {
    restoreHostRenderer(layer)
    return false
  }
  if (!styled.length && rulesApplied && type !== 'heatmap') return false
  if (!styled.length && type && type !== 'heatmap') {
    // The legend chooses colors, patterns, or both. An indoor floor plan
    // still drops patterns on a rules paint, but an unstyled layer keeps
    // the pair the embed draws for each category.
    return paintPresentation(layer, modules, features, mode, visualStyle, catalog)
  }
  if (!styled.length) {
    let paint = heatmapField(features, field, extents, paletteIndex)
    // The requested field can be a placeholder, or a column that does not
    // vary. Either makes this paint return false and leave the host renderer.
    // Fall back to the first varying measure so the first load still draws.
    if (!paint && field) {
      paint = heatmapField(features, undefined, extents, paletteIndex)
    }
    const renderer = paint ? classBreaksFor(modules, layer.geometryType, paint, paintMode) : null
    if (!renderer || !paint) return false
    if (layer.__audiomOriginalRenderer === undefined) {
      layer.__audiomOriginalRenderer = layer.renderer
    }
    // The feature tiles omit a statistic they were not asked for, and class
    // breaks on that column then draw no polygon. Ask for it before the
    // picture-fill renderer is assigned, the same way a Name field is already
    // on the weather zones.
    const requested = layer.outFields
    if (!requested || (!requested.includes('*') && !requested.includes(paint.field))) {
      layer.outFields = ['*']
      layer.refresh?.()
    }
    if (geographicFilter(layer)) liftPublishedScale(layer)
    layer.renderer = renderer
    return true
  }
  if (layer.__audiomOriginalRenderer === undefined) {
    layer.__audiomOriginalRenderer = layer.renderer
  }
  const idField = layer.objectIdField || 'OBJECTID'
  const groups = new Map<string, Record<string, unknown>>()
  const pairs: Array<{ id: string, key: string }> = []
  for (const feature of features) {
    const id = objectIdOf(feature, idField)
    if (!id) continue
    const attributes = feature.attributes || {}
    if (!featureIsStyled(attributes)) continue
    const key = styleKey(attributes)
    if (!groups.has(key)) groups.set(key, attributes)
    pairs.push({ id, key })
    feature.attributes = { ...feature.attributes, [STYLE_FIELD]: key }
  }
  const infos = [...groups.entries()].map(([value, attributes]) => ({
    value,
    symbol: symbolFor(modules, layer.geometryType, attributes, paintMode)
  })).filter((info) => info.symbol != null)
  if (!infos.length || !pairs.length) return false
  layer.renderer = new modules.UniqueValueRenderer({
    valueExpression: styleExpression(idField, pairs),
    uniqueValueInfos: infos
  })
  return true
}

/** Put the host renderer back. No-op when Audiom never painted the layer. */
export function restoreAudiomSymbols (layer: SymbolLayer | null | undefined): boolean {
  if (!layer || layer.__audiomOriginalRenderer === undefined) return false
  // Clear the hold first. A renderer watch would otherwise put the paint back.
  layer.__audiomRenderer = undefined
  layer.__audiomPaintSignature = undefined
  layer.renderer = layer.__audiomOriginalRenderer as SymbolLayer['renderer']
  delete layer.__audiomOriginalRenderer
  return true
}

/** Inputs that choose the symbols. Unchanged inputs must reuse the renderer. */
export function paintSignature (
  mode: VectorStyleMode,
  mapType: string | undefined,
  rulesApplied: boolean,
  catalog?: { field: string, values: readonly string[] },
  field?: string
): string {
  return `${mode}|${mapType || ''}|${rulesApplied ? 1 : 0}|${field || ''}|${catalog?.field || ''}|${catalog?.values.length || 0}`
}

/**
 * Put the loaded Audiom renderer back. Building a new one reloads its
 * pictures, and Esri draws the web map's statistic symbols until they load.
 */
export function holdAudiomRenderer (layer: SymbolLayer | null | undefined): boolean {
  const painted = layer?.__audiomRenderer
  if (!layer || painted == null || layer.renderer === painted) return false
  layer.renderer = painted as SymbolLayer['renderer']
  return true
}

/** Remember the renderer just assigned, and put it back if the map replaces it. */
export function rememberAudiomRenderer (layer: SymbolLayer, signature: string): void {
  layer.__audiomRenderer = layer.renderer
  layer.__audiomPaintSignature = signature
  const watchable = layer as SymbolLayer & {
    watch?: (name: string, cb: () => void) => unknown
  }
  if (layer.__audiomRendererGuard || typeof watchable.watch !== 'function') return
  layer.__audiomRendererGuard = true
  watchable.watch('renderer', () => {
    holdAudiomRenderer(layer)
  })
}

/**
 * Web Mercator scale at zoom 9. The embed's default labelMinZoom is 9, so
 * room names stay off a world view and on once the building is in frame.
 */
export const LABEL_MIN_SCALE = 1155581

/**
 * Same coalesce as the embed's detailed label, plus the service spellings
 * rules read (`NAME`) and the use type rules copy into `ruleName`.
 */
const LABEL_FIELDS = [
  'name', 'Name', 'NAME', 'NAME_LONG', 'NAME_SHORT',
  'Label', 'LABEL', 'label',
  'title', 'Title', 'TITLE',
  'ruleName',
  'USE_TYPE', 'use_type',
  'ruleType'
]

function eachLabelField (
  fields: LabelFieldList | undefined,
  visit: (field: { name?: string }) => void
): void {
  if (!fields) return
  if (typeof fields.forEach === 'function') {
    fields.forEach(visit)
    return
  }
  const list = fields as ArrayLike<{ name?: string }>
  for (let index = 0; index < list.length; index += 1) visit(list[index])
}

function fieldNames (fields: LabelFieldList | undefined): Map<string, string> {
  const names = new Map<string, string>()
  eachLabelField(fields, (field) => {
    if (field?.name) names.set(field.name.toLowerCase(), field.name)
  })
  return names
}

/** Schema fields the embed would print, in that preference order. */
export function labelFieldsOf (layer: LabelLayer | null | undefined): string[] {
  const known = fieldNames(layer?.fields)
  const ordered: string[] = []
  const add = (name: string | undefined) => {
    if (!name) return
    const actual = known.get(name.toLowerCase())
    if (!actual || ordered.some((item) => item.toLowerCase() === actual.toLowerCase())) return
    ordered.push(actual)
  }
  for (const field of LABEL_FIELDS) add(field)
  const display = layer?.displayField
  if (display && !/^(objectid|fid|oid|globalid)$/i.test(display)) add(display)
  return ordered
}

function arcadeField (name: string): string {
  return `$feature[${JSON.stringify(name)}]`
}

/**
 * Empty and "unlabeled" draw nothing. A direction arrow is not a caption.
 * A Level use type is the floor catalog the rules file excludes.
 */
export function labelExpression (
  fields: readonly string[],
  extras?: { directionField?: string, levelUseField?: string }
): string {
  const guards: string[] = []
  if (extras?.directionField) {
    guards.push(`if (!IsEmpty(${arcadeField(extras.directionField)})) return "";`)
  }
  if (extras?.levelUseField) {
    guards.push(`if (Lower(clean(${arcadeField(extras.levelUseField)})) == "level") return "";`)
  }
  const reads = fields.map((field) => `clean(${arcadeField(field)})`).join(', ')
  return [
    'function clean(value) {',
    '  if (IsEmpty(value)) return "";',
    '  var text = Trim(Text(value));',
    '  if (text == "" || Lower(text) == "unlabeled") return "";',
    '  return text;',
    '}',
    ...guards,
    `var values = [${reads}];`,
    'for (var i in values) {',
    '  if (values[i] != "") return values[i];',
    '}',
    'return "";'
  ].join('\n')
}

/** Polygon names sit in the room. Points sit on the point. Lines follow the line. */
export function labelPlacement (geometryType: string | undefined): string {
  const key = (geometryType || '').toLowerCase()
  if (key.includes('point')) return 'center-center'
  if (key.includes('line') || key.includes('polyline')) return 'center-along'
  return 'always-horizontal'
}

function audiomLabelClass (
  layer: LabelLayer,
  fields: readonly string[],
  mode: VectorStyleMode
): Record<string, unknown> {
  const known = fieldNames(layer.fields)
  const hidden = mode === VectorStyleMode.None || mode === VectorStyleMode.Hidden
  return {
    labelExpressionInfo: {
      expression: labelExpression(fields, {
        directionField: known.get('directionsymbol'),
        levelUseField: known.get('use_type')
      })
    },
    labelPlacement: labelPlacement(layer.geometryType),
    minScale: LABEL_MIN_SCALE,
    deconflictionStrategy: 'static',
    repeatLabel: false,
    allowOverrun: true,
    symbol: {
      type: 'text',
      color: hidden ? '#ffffff' : '#1f2933',
      haloColor: hidden ? '#000000' : '#ffffff',
      haloSize: hidden ? 2 : 1.5,
      horizontalAlignment: 'center',
      verticalAlignment: 'middle',
      font: { size: 12, family: 'Arial', weight: 'bold' }
    }
  }
}

function rememberLabels (layer: LabelLayer): void {
  if (layer.__audiomLabelState) return
  layer.__audiomLabelState = {
    labelingInfo: layer.labelingInfo,
    labelsVisible: layer.labelsVisible
  }
}

export interface LabelHint {
  /** Stamped on the query copy, not the live Esri layer. */
  floorCatalog?: boolean
  fields?: LabelFieldList
  displayField?: string
}

/**
 * Turn on the text the embed draws over each room. A floor catalog is hidden:
 * its name is "Level 1", and the rules file excludes that polygon. Host
 * labeling is saved so unmount can put the web map back.
 */
export function applyAudiomLabels (
  layer: LabelLayer | null | undefined,
  mode: VectorStyleMode = VectorStyleMode.Colors,
  showLabels = true,
  hint?: LabelHint
): boolean {
  if (!layer) return false
  if (hint?.floorCatalog || layer.floorCatalog || !showLabels) {
    rememberLabels(layer)
    try {
      // Empty the class as well as the flag. A web map site label stays
      // on screen when only labelsVisible is cleared.
      layer.labelingInfo = []
      layer.labelsVisible = false
      return true
    } catch {
      return false
    }
  }
  const fromLayer = labelFieldsOf(layer)
  const described: LabelLayer = fromLayer.length
    ? layer
    : {
        geometryType: layer.geometryType,
        fields: hint?.fields || layer.fields,
        displayField: hint?.displayField || layer.displayField
      }
  const fields = fromLayer.length ? fromLayer : labelFieldsOf(described)
  if (!fields.length) return false
  rememberLabels(layer)
  try {
    layer.labelingInfo = [audiomLabelClass(described, fields, mode)]
    layer.labelsVisible = true
    return true
  } catch {
    return false
  }
}

/** Put the host labeling back. No-op when Audiom never labeled the layer. */
export function restoreAudiomLabels (layer: LabelLayer | null | undefined): boolean {
  const saved = layer?.__audiomLabelState
  if (!layer || !saved) return false
  try {
    layer.labelingInfo = saved.labelingInfo
    layer.labelsVisible = saved.labelsVisible
  } catch {
    return false
  }
  delete layer.__audiomLabelState
  return true
}

export function patternTileUrl (token: unknown, size = 16, fill?: string, opacity?: number): string {
  return canonicalPatternTileUrl(token, size, fill, opacity)
}

export function patternToken (value: unknown): string {
  return canonicalPatternToken(value)
}

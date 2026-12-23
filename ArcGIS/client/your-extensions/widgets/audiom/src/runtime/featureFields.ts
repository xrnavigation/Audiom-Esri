/**
 * Attribute names tried, in order, when a layer has no display field.
 * Service spelling varies. The label-expression list is a different order
 * with extra columns and must not be folded into this.
 */
export const DISPLAY_NAME_FIELDS = [
  'name', 'Name', 'NAME', 'title', 'Title', 'TITLE', 'label', 'Label', 'LABEL'
] as const

/** A warning's spoken name is its subject, not a name column. Tried after the display field. */
const SUBJECT_FIELDS = ['Event', 'event', 'EVENT'] as const

/** Esri's usual object id when a layer does not name one. */
export const DEFAULT_OBJECT_ID_FIELD = 'OBJECTID'

/** A query that does not add its own filter. */
export const ALL_FEATURES_WHERE = '1=1'

/** Every published column. Never combined with a guessed name. */
export const ALL_FIELDS = '*'

/**
 * Synthetic record id for a style-legend name. Not a navigable feature.
 * Audiom-Front-End/src/runtime/hostIds.ts must keep this prefix.
 */
export const LEGEND_RECORD_PREFIX = 'legend:'

/** Experience Builder layer ids, and the record id built from one. Not a place. */
export const LAYER_ID_PATTERN = /-layer-\d/i

/** A short token, not a title. A name with spaces is not a category. */
export const MAX_CATEGORY_LENGTH = 40

/** Columns a plain layer uses for the kind of place, not its spoken title. */
export const CATEGORY_FIELDS = [
  'ruleType', 'RuleType', 'type', 'Type', 'TYPE', 'category', 'Category',
  'CATEGORY', 'class', 'Class', 'CLASS', 'fclass', 'amenity', 'Amenity',
  'landuse', 'Landuse', 'LANDUSE'
] as const

const QUERY_ID_FIELDS = [DEFAULT_OBJECT_ID_FIELD, 'FID'] as const

/** Accessor fields Object.keys can miss. Includes the name and subject columns. */
const ACCESSOR_FIELDS = [
  DEFAULT_OBJECT_ID_FIELD, 'objectid', 'FID', 'fid',
  ...DISPLAY_NAME_FIELDS,
  ...SUBJECT_FIELDS
] as const

export function objectIdFieldOf (layer?: { objectIdField?: string | null } | null): string {
  return layer?.objectIdField || DEFAULT_OBJECT_ID_FIELD
}

export function legendRecordId (value: string): string {
  return `${LEGEND_RECORD_PREFIX}${value}`
}

export function isLegendRecordId (id: string): boolean {
  return id.startsWith(LEGEND_RECORD_PREFIX)
}

type FieldRecord = { name?: string | null }
type FieldCatalog = Array<FieldRecord> | {
  forEach?: (fn: (field: FieldRecord) => void) => void
  length?: number
} | null

type FieldLayer = {
  fields?: FieldCatalog
  displayField?: string | null
  objectIdField?: string | null
}

/** Field names the layer actually publishes. An Esri catalog is a Collection, not always an array. */
export function layerFieldNames (layer?: FieldLayer | null): Set<string> {
  const names = new Set<string>()
  const fields = layer?.fields
  if (!fields) return names
  const add = (field?: FieldRecord | null) => {
    if (field?.name) names.add(field.name)
  }
  if (typeof (fields as { forEach?: unknown }).forEach === 'function') {
    (fields as { forEach: (fn: (field: FieldRecord) => void) => void }).forEach(add)
    return names
  }
  if (Array.isArray(fields)) {
    for (const field of fields) add(field)
  }
  return names
}

/**
 * Columns a query may request. Event on the states layer, or Name on the
 * warnings layer, is not a missing value: the service rejects the whole
 * query, and the step then says Empty Space.
 * `names` is the display field and the other place columns the layer has.
 * `all` is every published column, so a statistic still arrives. With no
 * catalog, only the fields the layer itself names are safe; `*` is the
 * fallback and is never combined with a guessed column.
 */
export function queryFields (layer?: FieldLayer | null, mode: 'names' | 'all' = 'names'): string[] {
  const known = layerFieldNames(layer)
  if (mode === 'all') return known.size > 0 ? [...known] : [ALL_FIELDS]
  const wanted = [
    layer?.displayField,
    layer?.objectIdField,
    ...SUBJECT_FIELDS,
    ...DISPLAY_NAME_FIELDS,
    ...QUERY_ID_FIELDS
  ]
  const out: string[] = []
  const seen = new Set<string>()
  for (const field of wanted) {
    if (!field || seen.has(field)) continue
    if (known.size === 0 && field !== layer?.displayField && field !== layer?.objectIdField) continue
    if (known.size > 0 && !known.has(field)) continue
    seen.add(field)
    out.push(field)
  }
  if (out.length) return out
  return [ALL_FIELDS]
}

/** Experience Builder layer ids, and the record id we build from one. Not a place. */
export function looksLikeLayerId (value: string): boolean {
  return LAYER_ID_PATTERN.test(value)
}

/** "US States and Territories" and "US States and Territories:" name the layer, not the state. */
export function isLayerTitle (value: string, title?: string | null): boolean {
  const layer = title?.trim()
  if (!layer) return false
  return value.trim().replace(/:\s*$/, '').trim().toLowerCase() === layer.toLowerCase()
}

export function isPlaceName (value: string, layer?: { title?: string | null, id?: string | null }): boolean {
  const text = value.trim()
  if (!text) return false
  if (isLayerTitle(text, layer?.title)) return false
  if (looksLikeLayerId(text)) return false
  if (layer?.id && (text === layer.id || text.startsWith(`${layer.id}-`))) return false
  return true
}

/**
 * The place a layer would speak: its display field, then a warning subject,
 * then a name column. A layer title or a layer id is not a place.
 */
export function placeName (
  attributes: Record<string, unknown> | null | undefined,
  layer?: { displayField?: string | null, title?: string | null, id?: string | null }
): string | null {
  if (!attributes) return null
  const seen = new Set<string>()
  const fields = [layer?.displayField, ...SUBJECT_FIELDS, ...DISPLAY_NAME_FIELDS]
  for (const field of fields) {
    if (!field || seen.has(field)) continue
    seen.add(field)
    const value = attributes[field]
    if (typeof value !== 'string') continue
    const text = value.trim()
    if (isPlaceName(text, layer)) return text
  }
  return null
}

/**
 * Esri attribute bags are Accessors. Object.keys misses the fields, and a
 * spread drops Name and Event, which is how a state became its layer title.
 */
export function plainAttributes (attributes: unknown): Record<string, unknown> {
  if (!attributes || typeof attributes !== 'object') return {}
  const source = attributes as Record<string, unknown> & { toJSON?: () => Record<string, unknown> }
  const copy: Record<string, unknown> = {}
  if (typeof source.toJSON === 'function') {
    const json = source.toJSON()
    if (json && typeof json === 'object') Object.assign(copy, json)
  }
  for (const key of Object.keys(source)) copy[key] = source[key]
  for (const field of ACCESSOR_FIELDS) {
    if (copy[field] === undefined && source[field] !== undefined) copy[field] = source[field]
  }
  return copy
}

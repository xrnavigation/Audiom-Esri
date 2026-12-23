/**
 * The embed's presentation colors and patterns.
 * Kept in step with Audiom-Front-End/src/components/TravelMap/utils/vectorAppearance.ts.
 * The widget cannot import that file: Experience Builder compiles this folder.
 */
/** Empty means the outdoor palette. Indoor and geology are named. */
export const VISUAL_STYLE_OUTDOOR = ''
export const VISUAL_STYLE_INDOOR = 'indoor'
export const VISUAL_STYLE_GEOLOGY = 'geology'

const PALETTES = {
  indoor: ['#6d28d9', '#0072b2', '#f0c419', '#009e73', '#cc3e78', '#56b4e9', '#d55e00', '#374151'],
  outdoor: ['#008450', '#0072b2', '#e6ab02', '#6d28d9', '#c44569', '#56b4e9', '#d55e00', '#4d4d4d'],
  geology: ['#a65e2e', '#6d28d9', '#008450', '#e6ab02', '#0072b2', '#56b4e9', '#d55e00', '#c44569']
} as const

const PATTERNS = [
  'dot-pattern',
  'empty-square-pattern',
  'grid-pattern',
  'diagonal-line-pattern',
  'caret-pattern'
] as const

const GENERIC_TYPES = new Set([
  'feature', 'feature collection', 'featurecollection', 'geometry', 'geometrycollection',
  'polygon', 'multipolygon', 'line string', 'linestring', 'multilinestring',
  'point', 'multipoint', 'object', 'objects', 'poi', 'place', 'places',
  'data', 'default', 'unknown', 'unnamed', 'none', 'null'
])

const NAME_CATEGORIES = [
  { aliases: ['closed exit', 'closed exits'], label: 'Closed exits', index: 4 },
  { aliases: ['booth', 'booths', 'exhibitor stand'], label: 'Booths', index: 0 },
  { aliases: ['island', 'islands'], label: 'Islands', index: 1 },
  { aliases: ['table', 'tables', 'tt'], label: 'Tables', index: 2 },
  { aliases: ['hallway', 'hallways', 'corridor', 'corridors', 'walkway', 'walkways'], label: 'Hallways', index: 3 },
  { aliases: ['entrance', 'entrances', 'entry', 'door', 'doors', 'exit', 'exits'], label: 'Entrances and exits', index: 5 },
  { aliases: ['ballroom', 'ballrooms', 'room', 'rooms', 'office', 'offices'], label: 'Rooms', index: 6 },
  { aliases: ['check in', 'checkin', 'customer service', 'service desk', 'registration'], label: 'Service desks', index: 7 }
] as const

const textValue = (value: unknown): string => typeof value === 'string' ? value.trim() : ''

const normalize = (value: string): string =>
  value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ')

const displayLabel = (value: string): string =>
  // replaceAll is ES2021. This client's lib is ES6.
  value.replace(/_/g, ' ').replace(/\s+/g, ' ').trim()

export interface VisualCategory {
  key: string
  label: string
  index: number
}

const categoryIndex = (key: string): number => {
  const known = NAME_CATEGORIES.find(({ aliases }) => aliases.some((alias) => alias === key))
  if (known) return known.index
  let hash = 0
  for (const character of key) hash = (hash * 31 + character.charCodeAt(0)) >>> 0
  return hash
}

/** Infer presentation groups without rewriting the feature's authored rule type. */
export function resolveVisualCategory (properties: Record<string, unknown>): VisualCategory {
  const source = normalize(textValue(properties.sourceName))
  const rule = properties['audiom:rule']
  const fallbackRole = typeof rule === 'object' && rule !== null &&
    'layerNameFallback' in rule && rule.layerNameFallback === true && 'role' in rule
    ? normalize(textValue((rule as { role?: unknown }).role))
    : ''
  for (const value of [properties.ruleType, properties.ruleName, properties.type]) {
    const label = displayLabel(textValue(value))
    const key = normalize(label)
    if (key && !GENERIC_TYPES.has(key) && key !== source && key !== fallbackRole) {
      const known = NAME_CATEGORIES.find(({ aliases }) => aliases.some((alias) => alias === key))
      if (known) return { key: normalize(known.label), label: known.label, index: known.index }
      return { key, label, index: categoryIndex(key) }
    }
  }
  const name = textValue(properties.name) || textValue(properties.Name)
  const key = normalize(name.replace(/\p{N}+/gu, ' '))
  const words = ` ${key} `
  const known = NAME_CATEGORIES.find(({ aliases }) => aliases.some((alias) => words.includes(` ${alias} `)))
  if (known) return { key: normalize(known.label), label: known.label, index: known.index }
  if (key) {
    return {
      key,
      label: displayLabel(name.replace(/[#\p{N}]+/gu, ' ')).trim(),
      index: categoryIndex(key)
    }
  }
  const label = displayLabel(textValue(properties.sourceName)) || 'Objects'
  return { key: normalize(label), label, index: categoryIndex(normalize(label)) }
}

export type AppearanceGeometry = 'Point' | 'LineString' | 'MultiLineString' | 'Polygon' | undefined

/** Presentation-only defaults. An authored fill or pattern wins. */
export function resolveVectorAppearance (
  properties: Record<string, unknown>,
  visualStyle: string,
  geometryType?: AppearanceGeometry
): { fill: string, stroke?: string, 'fill-pattern': string } {
  const category = resolveVisualCategory(properties)
  const palette = visualStyle === VISUAL_STYLE_INDOOR
    ? PALETTES.indoor
    : visualStyle === VISUAL_STYLE_GEOLOGY
      ? PALETTES.geology
      : PALETTES.outdoor
  const isLine = geometryType === 'LineString' || geometryType === 'MultiLineString'
  const categoryColor = palette[category.index % palette.length]
  const color = isLine
    ? textValue(properties.stroke) || textValue(properties.fill) || categoryColor
    : textValue(properties.fill) || textValue(properties.stroke) || categoryColor
  return {
    ...(isLine ? { stroke: color } : {}),
    fill: color,
    'fill-pattern': textValue(properties['fill-pattern']) || PATTERNS[category.index % PATTERNS.length]
  }
}

export function geometryKind (esriType: string | undefined): AppearanceGeometry {
  const type = (esriType || '').toLowerCase()
  if (type.includes('polyline') || type.includes('line')) return 'LineString'
  if (type.includes('point')) return 'Point'
  if (type.includes('polygon')) return 'Polygon'
  return undefined
}

import { applyAudiomLabels, applyAudiomSymbols, BOTH_FILL_FACTOR, colorWithOpacity, fillOpacityFor, heatmapField, holdAudiomRenderer, labelExpression, labelFieldsOf, LABEL_MIN_SCALE, rememberAudiomRenderer, restoreAudiomLabels, restoreAudiomSymbols, styleKey, symbolFor, patternTileUrl, VectorStyleMode } from '../../src/runtime/audiomSymbols'
import { patternTileSvg } from '../../src/runtime/patternTiles'
import { resolveVectorAppearance } from '../../src/runtime/vectorAppearance'

class FakeSymbol {
  properties: unknown
  constructor (properties: unknown) {
    this.properties = properties
  }
}

const modules = {
  SimpleFillSymbol: FakeSymbol,
  SimpleLineSymbol: FakeSymbol,
  SimpleMarkerSymbol: FakeSymbol,
  UniqueValueRenderer: FakeSymbol,
  ClassBreaksRenderer: FakeSymbol,
  PictureFillSymbol: FakeSymbol
}

describe('audiom symbols', () => {
  it('folds opacity into an Esri color and leaves opaque hex alone', () => {
    expect(colorWithOpacity('#7bbf75', 1)).toBe('#7bbf75')
    expect(colorWithOpacity('#7bbf75', 0.5)).toEqual([123, 191, 117, 128])
  })

  it('hashes every visual key so width and dash are distinct styles', () => {
    const base = { fill: '#7bbf75', stroke: '#04203e' }
    expect(styleKey(base)).not.toBe(styleKey({ ...base, 'stroke-width': 4 }))
    expect(styleKey(base)).not.toBe(styleKey({ ...base, 'stroke-dasharray': '4,3' }))
    expect(styleKey(base)).not.toBe(styleKey({ ...base, 'fill-opacity': 0.4 }))
    expect(styleKey(base)).not.toBe(styleKey({ ...base, 'fill-pattern': 'grid-pattern' }))
  })

  it('compiles width, opacity, dash, and the canonical pattern bitmap', () => {
    const line = symbolFor(modules, 'polyline', {
      stroke: '#04203e',
      'stroke-width': 4,
      'stroke-dasharray': '4,3'
    }) as FakeSymbol
    expect(line.properties).toMatchObject({ color: '#04203e', width: 4, style: 'dash' })

    const fill = symbolFor(modules, 'polygon', {
      fill: '#7bbf75',
      'fill-opacity': 0.5,
      stroke: '#04203e',
      'stroke-width': 2
    }, VectorStyleMode.Colors) as FakeSymbol
    expect(fill.properties).toMatchObject({
      color: [123, 191, 117, 128],
      style: 'solid'
    })

    const colorsOnly = symbolFor(modules, 'polygon', {
      fill: '#7bbf75',
      'fill-pattern': 'caret-pattern',
      stroke: '#04203e'
    }, VectorStyleMode.Colors) as FakeSymbol
    expect(colorsOnly.properties).toMatchObject({
      color: '#7bbf75',
      style: 'solid'
    })
  })

  it('uses the embed both-mode fill factor and keeps a loaded renderer', () => {
    expect(fillOpacityFor(VectorStyleMode.Both, undefined)).toBe(BOTH_FILL_FACTOR)
    expect(fillOpacityFor(VectorStyleMode.Colors, 0.5)).toBe(0.5)
    const both = symbolFor(modules, 'polygon', {
      fill: '#7bbf75',
      'fill-pattern': 'caret-pattern'
    }, VectorStyleMode.Both) as FakeSymbol
    expect((both.properties as { url?: string }).url).toBe(
      patternTileUrl('caret-pattern', 16, '#7bbf75', BOTH_FILL_FACTOR)
    )
    const host = { type: 'class-breaks', field: 'HrsUntilExpiration' }
    const painted = { type: 'unique-value' }
    const layer = {
      renderer: painted as unknown,
      watch (name: string, cb: () => void) {
        this.onRenderer = name === 'renderer' ? cb : undefined
      },
      onRenderer: undefined as (() => void) | undefined
    }
    rememberAudiomRenderer(layer, 'both')
    layer.renderer = host
    layer.onRenderer?.()
    expect(layer.renderer).toBe(painted)
    expect(holdAudiomRenderer(layer)).toBe(false)
    layer.renderer = host
    expect(holdAudiomRenderer(layer)).toBe(true)
    expect(layer.renderer).toBe(painted)
  })

  it('suppresses fill color in patterns mode and skips none/hidden', () => {
    const patterned = symbolFor(modules, 'polygon', {
      fill: '#ff0000',
      'fill-pattern': 'dot-pattern'
    }, VectorStyleMode.Patterns) as FakeSymbol
    expect((patterned.properties as { url?: string }).url).toBe(patternTileUrl('dot-pattern'))
    expect((patterned.properties as { color?: string }).color).toBeUndefined()
    expect(symbolFor(modules, 'polygon', { fill: '#ff0000' }, VectorStyleMode.None)).toBeNull()
    expect(symbolFor(modules, 'polygon', { fill: '#ff0000' }, VectorStyleMode.Hidden)).toBeNull()
  })

  it('saves the host renderer and restores it', () => {
    const host = { kind: 'host' }
    const layer = {
      geometryType: 'polygon',
      renderer: host,
      features: [{ attributes: { fill: '#7bbf75', 'stroke-width': 3, OBJECTID: 1 } }]
    }
    expect(applyAudiomSymbols(layer, modules, layer.features)).toBe(true)
    expect(layer.renderer).not.toBe(host)
    const painted = layer.renderer as unknown as FakeSymbol
    expect(String((painted.properties as { valueExpression?: string }).valueExpression)).toContain('OBJECTID')
    expect(String((painted.properties as { valueExpression?: string }).valueExpression)).toContain('#7bbf75')
    expect(restoreAudiomSymbols(layer)).toBe(true)
    expect(layer.renderer).toBe(host)
    expect(restoreAudiomSymbols(layer)).toBe(false)
  })

  it('paints a varying numeric field with class breaks instead of an object-id expression', () => {
    const host = { kind: 'host', type: 'simple' }
    const features = [1, 2, 3, 4, 5].map((value) => ({
      attributes: { OBJECTID: value, percent: value * 10 }
    }))
    const layer = { geometryType: 'polygon', objectIdField: 'OBJECTID', renderer: host, features }
    expect(heatmapField(features)?.field).toBe('percent')
    expect(applyAudiomSymbols(layer, modules, features, VectorStyleMode.Both)).toBe(true)
    expect(layer.renderer).not.toBe(host)
    const painted = layer.renderer as unknown as FakeSymbol
    const properties = painted.properties as {
      field?: string
      valueExpression?: string
      classBreakInfos?: Array<{ symbol: FakeSymbol }>
    }
    expect(properties.field).toBe('percent')
    expect(properties.valueExpression).toBeUndefined()
    expect(properties.classBreakInfos).toHaveLength(5)
    const first = properties.classBreakInfos?.[0].symbol.properties as { url?: string }
    const last = properties.classBreakInfos?.[4].symbol.properties as { url?: string }
    expect(Buffer.from(String(first.url).split(',')[1], 'base64').toString()).toContain('#edf8fb')
    expect(Buffer.from(String(last.url).split(',')[1], 'base64').toString()).toContain('#810f7c')
    expect(restoreAudiomSymbols(layer)).toBe(true)
    expect(layer.renderer).toBe(host)
  })

  it('uses the dropdown index for the ramp, not the property-key index', () => {
    const features = [1, 2, 3, 4, 5].map((value) => ({
      attributes: { OBJECTID: value, parcel_int: value, total_percent: value * 10 }
    }))
    const layer = {
      geometryType: 'polygon',
      objectIdField: 'OBJECTID',
      renderer: { kind: 'host', type: 'simple' },
      features
    }
    expect(applyAudiomSymbols(layer, modules, features, VectorStyleMode.Colors, 'total_percent', undefined, 1)).toBe(true)
    const painted = layer.renderer as unknown as FakeSymbol
    const infos = (painted.properties as { classBreakInfos?: Array<{ symbol: FakeSymbol }> }).classBreakInfos
    expect((infos?.[0].symbol.properties as { color?: string }).color).toBe('#fafa6e')
    expect((infos?.[4].symbol.properties as { color?: string }).color).toBe('#2a4858')
    expect(applyAudiomSymbols(layer, modules, features, VectorStyleMode.Colors, 'parcel_int', undefined, 0)).toBe(true)
    const firstStatistic = layer.renderer as unknown as FakeSymbol
    const firstInfos = (firstStatistic.properties as { classBreakInfos?: Array<{ symbol: FakeSymbol }> }).classBreakInfos
    expect((firstInfos?.[0].symbol.properties as { color?: string }).color).toBe('#edf8fb')
    expect((firstInfos?.[4].symbol.properties as { color?: string }).color).toBe('#810f7c')
  })

  it('keeps a saved host renderer when a later paint has nothing to draw', () => {
    const host = { kind: 'host', type: 'simple' }
    const painted = { kind: 'painted' }
    const layer = {
      geometryType: 'polygon',
      renderer: painted,
      __audiomOriginalRenderer: host,
      features: [{ attributes: { OBJECTID: 1, name: 'Hall' } }]
    }
    expect(applyAudiomSymbols(layer, modules, layer.features)).toBe(false)
    expect(layer.renderer).toBe(painted)
    expect(layer.__audiomOriginalRenderer).toBe(host)
  })

  it('paints a rules file category onto indoor features instead of the host renderer', () => {
    const host = { kind: 'host', type: 'simple' }
    const features = [
      { attributes: { OBJECTID: 1, USE_TYPE: 'Office', fill: '#e7ecef', stroke: '#6c757d', 'fill-pattern': 'dot-pattern' } },
      { attributes: { OBJECTID: 2, USE_TYPE: 'Corridor', fill: '#d8e2dc', stroke: '#6c757d', 'fill-pattern': 'grid-pattern' } }
    ]
    const layer = {
      geometryType: 'polygon',
      objectIdField: 'OBJECTID',
      renderer: host,
      features,
      __audiomOriginalRenderer: undefined as unknown
    }
    expect(applyAudiomSymbols(layer, modules, features, VectorStyleMode.Colors, undefined, undefined, 0, 'indoor')).toBe(true)
    const painted = layer.renderer as unknown as FakeSymbol
    const properties = painted.properties as {
      field?: string
      uniqueValueInfos?: Array<{ value: string }>
      defaultSymbol?: unknown
    }
    expect(properties.field).toBe('USE_TYPE')
    expect(properties.uniqueValueInfos?.map((info) => info.value).sort()).toEqual(['Corridor', 'Office'])
    expect(properties.defaultSymbol).toBeTruthy()
    expect(layer.__audiomOriginalRenderer).toBe(host)
  })

  it('paints indoor floors with colors and ignores fill patterns', () => {
    const features = [
      { attributes: { OBJECTID: 1, USE_TYPE: 'Restroom', fill: '#e7ecef', stroke: '#6c757d', 'fill-pattern': 'dot-pattern' } }
    ]
    const layer = {
      geometryType: 'polygon',
      objectIdField: 'OBJECTID',
      renderer: { kind: 'host', type: 'simple' },
      features
    }
    expect(applyAudiomSymbols(layer, modules, features, VectorStyleMode.Both, undefined, undefined, 0, 'indoor')).toBe(true)
    const painted = layer.renderer as unknown as FakeSymbol
    const infos = (painted.properties as { uniqueValueInfos?: Array<{ symbol: FakeSymbol }> }).uniqueValueInfos
    expect((infos?.[0].symbol.properties as { url?: string }).url).toBeUndefined()
    expect((infos?.[0].symbol.properties as { color?: string }).color).toBe('#e7ecef')
  })

  it('leaves the host renderer when a rules file excluded every feature', () => {
    const host = { kind: 'host', type: 'simple' }
    const features = [{ attributes: { OBJECTID: 1, USE_TYPE: 'Level' } }]
    const layer = {
      geometryType: 'polygon',
      renderer: host,
      features
    }
    expect(applyAudiomSymbols(layer, modules, features, VectorStyleMode.Colors, undefined, undefined, 0, 'indoor', true)).toBe(false)
    expect(layer.renderer).toBe(host)
  })

  it('paints the embed category color and pattern instead of a transparent host fill', () => {
    const host = { kind: 'host', type: 'simple' }
    const features = [
      { attributes: { OBJECTID: 1, Event: 'Tornado Warning', percent: 10 } },
      { attributes: { OBJECTID: 2, Event: 'Tornado Warning', percent: 20 } },
      { attributes: { OBJECTID: 3, Event: 'Flood Warning', percent: 30 } }
    ]
    const layer: {
      geometryType: string
      objectIdField: string
      displayField: string
      title: string
      renderer: { kind?: string, type?: string, symbol?: { properties?: { color?: string, url?: string } }, properties?: unknown }
      features: typeof features
      __audiomOriginalRenderer?: unknown
    } = {
      geometryType: 'polygon',
      objectIdField: 'OBJECTID',
      displayField: 'Event',
      title: 'Events',
      renderer: host,
      features
    }
    const tornado = resolveVectorAppearance({ name: 'Tornado Warning', sourceName: 'Events' }, '', 'Polygon')
    const flood = resolveVectorAppearance({ name: 'Flood Warning', sourceName: 'Events' }, '', 'Polygon')
    expect(tornado.fill).not.toBe(flood.fill)
    expect(applyAudiomSymbols(layer, modules, features, VectorStyleMode.Both, undefined, undefined, 0, 'travel')).toBe(true)
    expect(layer.renderer).not.toBe(host)
    expect(layer.__audiomOriginalRenderer).toBe(host)
    const painted = layer.renderer as unknown as FakeSymbol
    const infos = (painted.properties as {
      field?: string
      uniqueValueInfos?: Array<{ value: string, symbol: FakeSymbol }>
      defaultSymbol?: FakeSymbol
    })
    expect(infos.field).toBe('Event')
    expect(infos.uniqueValueInfos?.map((info) => info.value).sort()).toEqual(['Flood Warning', 'Tornado Warning'])
    const tornadoSymbol = infos.uniqueValueInfos?.find((info) => info.value === 'Tornado Warning')?.symbol
    const tile = Buffer.from(String((tornadoSymbol?.properties as { url?: string }).url).split(',')[1], 'base64').toString()
    expect(tile).toBe(patternTileSvg(tornado['fill-pattern'], 16, tornado.fill, BOTH_FILL_FACTOR))
    expect(infos.defaultSymbol).toBeTruthy()
    expect(applyAudiomSymbols(layer, modules, features, VectorStyleMode.Both, undefined, undefined, 0, 'travel', false, '', {
      field: 'Name',
      values: ['Abbeville', 'Absaroka Mountains', 'Accomack']
    })).toBe(true)
    const catalogPaint = layer.renderer as unknown as FakeSymbol
    const catalogInfos = (catalogPaint.properties as {
      field?: string
      uniqueValueInfos?: Array<{ value: string, symbol: FakeSymbol }>
    }).uniqueValueInfos
    expect(catalogInfos?.map((info) => info.value)).toEqual(['Abbeville', 'Absaroka Mountains', 'Accomack'])
    expect(catalogInfos?.[0].symbol).not.toBe(catalogInfos?.[1].symbol)
    expect(applyAudiomSymbols(layer, modules, features, VectorStyleMode.Colors, 'percent', undefined, 0, 'heatmap')).toBe(true)
    expect(layer.__audiomOriginalRenderer).toBe(host)
    expect(applyAudiomSymbols(layer, modules, features, VectorStyleMode.Colors, undefined, undefined, 0, 'indoor')).toBe(true)
    expect(layer.renderer).not.toBe(host)
    expect(layer.__audiomOriginalRenderer).toBe(host)
    expect(applyAudiomSymbols(layer, modules, features, VectorStyleMode.Colors, undefined, undefined, 0, 'standard')).toBe(true)
    expect((layer.renderer as unknown as FakeSymbol).properties).toMatchObject({ field: 'Event' })
  })

  it('leaves a filtered census renderer in place instead of replacing it', () => {
    const host = { type: 'unique-value', field: 'B03002_001E' }
    const features = [{ attributes: { OBJECTID: 1, State: 'Hawaii' } }]
    const layer = {
      geometryType: 'polygon',
      renderer: host,
      definitionExpression: "State = 'Hawaii'",
      features,
      __audiomOriginalRenderer: host
    }
    expect(applyAudiomSymbols(layer, modules, features, VectorStyleMode.Colors, undefined, undefined, 0, 'indoor')).toBe(false)
    expect(layer.renderer).toBe(host)
    expect(layer.__audiomOriginalRenderer).toBeUndefined()
  })

  it('paints Hawaii tracts with the same picture-fill class breaks as the weather polygons', () => {
    const host = { type: 'unique-value' }
    const features = [1, 2, 3, 4, 5].map((value) => ({
      attributes: {
        OBJECTID: value,
        NAME: `Tract ${value}`,
        B03002_001E: value * 100,
        ruleType: 'geographic'
      }
    }))
    const layer = {
      geometryType: 'polygon',
      objectIdField: 'OBJECTID',
      renderer: host,
      definitionExpression: "State = 'Hawaii'",
      minScale: 5073222,
      features
    }
    expect(applyAudiomSymbols(
      layer, modules, features, VectorStyleMode.Both, 'B03002_001E', undefined, 0, 'heatmap', true
    )).toBe(true)
    expect(layer.renderer).not.toBe(host)
    expect((layer.renderer as FakeSymbol).properties).toMatchObject({ field: 'B03002_001E' })
    expect(layer.outFields).toEqual(['*'])
    expect(layer.minScale).toBe(0)
  })

  it('clears the last color or pattern when both legend toggles are off', () => {
    const features = [1, 2, 3, 4, 5].map((value) => ({
      attributes: { OBJECTID: value, B03002_001E: value * 1000 }
    }))
    const layer = {
      geometryType: 'polygon',
      objectIdField: 'OBJECTID',
      renderer: { type: 'unique-value' },
      features,
      __audiomRenderer: { type: 'class-breaks' }
    }
    expect(applyAudiomSymbols(
      layer, modules, features, VectorStyleMode.Both, 'B03002_001E', undefined, 0, 'heatmap'
    )).toBe(true)
    const patterned = layer.renderer
    expect(applyAudiomSymbols(
      layer, modules, features, VectorStyleMode.None, 'B03002_001E', undefined, 0, 'heatmap'
    )).toBe(true)
    expect(layer.renderer).not.toBe(patterned)
    expect(layer.__audiomRenderer).toBeUndefined()
    const painted = layer.renderer as { type: string, symbol: FakeSymbol }
    expect(painted.type).toBe('simple')
    expect(painted.symbol.properties).toMatchObject({ color: '#9ca3af', style: 'solid' })
    expect((painted.symbol.properties as { url?: string }).url).toBeUndefined()
  })

  it('bakes a pattern tile into each heatmap class, matching the weather picture fills', () => {
    const features = [1, 2, 3, 4, 5].map((value) => ({
      attributes: { OBJECTID: value, B03002_001E: value * 1000 }
    }))
    const layer = {
      geometryType: 'polygon',
      objectIdField: 'OBJECTID',
      renderer: { type: 'unique-value' },
      definitionExpression: "State = 'Hawaii'",
      features
    }
    expect(applyAudiomSymbols(
      layer, modules, features, VectorStyleMode.Both, 'B03002_001E', undefined, 0, 'heatmap', true
    )).toBe(true)
    const painted = layer.renderer as FakeSymbol
    const infos = (painted.properties as { classBreakInfos?: Array<{ symbol: FakeSymbol }> }).classBreakInfos
    expect(infos?.[0].symbol.properties).toMatchObject({ width: 16, height: 16 })
    expect(String((infos?.[0].symbol.properties as { url?: string }).url)).toContain('data:image/svg+xml')
  })

  it('paints the statistic when a rules file only names the tracts', () => {
    const host = { type: 'unique-value' }
    const features = [1, 2, 3, 4, 5].map((value) => ({
      attributes: {
        OBJECTID: value,
        NAME: `Tract ${value}`,
        B03002_001E: value * 100,
        ruleType: 'geographic',
        ruleName: `Tract ${value}`
      }
    }))
    const layer = { geometryType: 'polygon', objectIdField: 'OBJECTID', renderer: host, features }
    expect(applyAudiomSymbols(layer, modules, features, VectorStyleMode.Colors, 'B03002_001E', undefined, 0, 'heatmap', true)).toBe(true)
    expect(layer.renderer).not.toBe(host)
    expect((layer.renderer as FakeSymbol).properties).toMatchObject({ field: 'B03002_001E' })
  })

  it('keeps polygon class breaks for a heatmap map type', () => {
    const host = { kind: 'host', type: 'simple' }
    const features = [1, 2, 3, 4, 5].map((value) => ({
      attributes: { OBJECTID: value, percent: value * 10 }
    }))
    const layer = {
      geometryType: 'polygon',
      objectIdField: 'OBJECTID',
      renderer: host,
      features
    }
    expect(applyAudiomSymbols(layer, modules, features, VectorStyleMode.Colors, 'percent')).toBe(true)
    const painted = layer.renderer as unknown as FakeSymbol
    const properties = painted.properties as {
      field?: string
      classBreakInfos?: unknown[]
    }
    expect(properties.field).toBe('percent')
    expect(properties.classBreakInfos).toHaveLength(5)
    expect(restoreAudiomSymbols(layer)).toBe(true)
    expect(layer.renderer).toBe(host)
  })

  it('does not replace a host heatmap renderer', () => {
    const host = { kind: 'heatmap', type: 'heatmap' }
    const layer = {
      geometryType: 'polygon',
      renderer: host,
      features: [{ attributes: { OBJECTID: 1, percent: 10 } }, { attributes: { OBJECTID: 2, percent: 90 } }]
    }
    expect(applyAudiomSymbols(layer, modules, layer.features)).toBe(false)
    expect(layer.renderer).toBe(host)
  })

  it('rebuilds class breaks when the pattern or color mode changes', () => {
    const features = [1, 2, 3, 4, 5].map((value) => ({
      attributes: { OBJECTID: value, percent: value * 10 }
    }))
    const layer = {
      geometryType: 'polygon',
      objectIdField: 'OBJECTID',
      renderer: { kind: 'host', type: 'simple' },
      features
    }
    expect(applyAudiomSymbols(layer, modules, features, VectorStyleMode.Colors, 'percent')).toBe(true)
    const colors = layer.renderer as unknown as FakeSymbol
    const colorSymbol = (colors.properties as {
      classBreakInfos: Array<{ symbol: FakeSymbol }>
    }).classBreakInfos[0].symbol
    expect((colorSymbol.properties as { url?: string }).url).toBeUndefined()
    expect((colorSymbol.properties as { color?: string }).color).toBeTruthy()

    expect(applyAudiomSymbols(layer, modules, features, VectorStyleMode.Patterns, 'percent')).toBe(true)
    const patterns = layer.renderer as unknown as FakeSymbol
    expect(patterns).not.toBe(colors)
    const patternSymbol = (patterns.properties as {
      classBreakInfos: Array<{ symbol: FakeSymbol }>
    }).classBreakInfos[0].symbol
    expect(String((patternSymbol.properties as { url?: string }).url)).toContain('svg')
    expect((patternSymbol.properties as { color?: string }).color).toBeUndefined()
  })

  it('paints a varying measure when the requested field is missing or flat', () => {
    const features = [1, 2, 3, 4, 5].map((value) => ({
      attributes: { OBJECTID: value, percent: value * 10, code: 1 }
    }))
    const layer = {
      geometryType: 'polygon',
      objectIdField: 'OBJECTID',
      renderer: { kind: 'host', type: 'simple' },
      features
    }
    expect(applyAudiomSymbols(layer, modules, features, VectorStyleMode.Colors, 'casesPerOneMillion')).toBe(true)
    expect((layer.renderer as unknown as FakeSymbol).properties).toMatchObject({ field: 'percent' })

    const flat = {
      geometryType: 'polygon',
      objectIdField: 'OBJECTID',
      renderer: { kind: 'host', type: 'simple' },
      features
    }
    expect(applyAudiomSymbols(flat, modules, features, VectorStyleMode.Patterns, 'code', {
      code: { min: 1, max: 1 }
    })).toBe(true)
    const painted = flat.renderer as unknown as FakeSymbol
    expect(painted.properties).toMatchObject({ field: 'percent' })
    const symbol = (painted.properties as {
      classBreakInfos: Array<{ symbol: FakeSymbol }>
    }).classBreakInfos[0].symbol
    expect(String((symbol.properties as { url?: string }).url)).toContain('svg')
  })

  it('leaves a layer with no Audiom style keys untouched', () => {
    const host = { kind: 'host' }
    const layer = {
      geometryType: 'polygon',
      renderer: host,
      features: [{ attributes: { OBJECTID: 1, name: 'Hall' } }]
    }
    expect(applyAudiomSymbols(layer, modules, layer.features)).toBe(false)
    expect(layer.renderer).toBe(host)
  })
})

describe('audiom labels', () => {
  const units = {
    geometryType: 'polygon',
    fields: [{ name: 'NAME' }, { name: 'USE_TYPE' }, { name: 'OBJECTID' }],
    displayField: 'NAME',
    labelingInfo: [{ kind: 'host' }],
    labelsVisible: false
  }

  it('prefers the room name fields the embed prints, not the object id', () => {
    expect(labelFieldsOf(units)).toEqual(['NAME', 'USE_TYPE'])
    expect(labelFieldsOf({
      fields: [{ name: 'name' }, { name: 'ruleName' }, { name: 'directionSymbol' }]
    })).toEqual(['name', 'ruleName'])
  })

  it('skips empty, unlabeled, direction arrows, and Level polygons', () => {
    const expression = labelExpression(['NAME', 'USE_TYPE'], {
      directionField: 'directionSymbol',
      levelUseField: 'USE_TYPE'
    })
    expect(expression).toContain('unlabeled')
    const values = expression.slice(expression.indexOf('var values'))
    expect(values.indexOf('$feature["NAME"]')).toBeLessThan(values.indexOf('$feature["USE_TYPE"]'))
    expect(expression).toContain('$feature["directionSymbol"]')
    expect(expression).toContain('== "level"')
  })

  it('labels an indoor room layer and restores the host labeling', () => {
    const layer = { ...units }
    expect(applyAudiomLabels(layer, VectorStyleMode.Colors, true)).toBe(true)
    expect(layer.labelsVisible).toBe(true)
    const info = (layer.labelingInfo as unknown as Array<{
      minScale: number
      labelPlacement: string
      symbol: { color: string, haloColor: string }
      labelExpressionInfo: { expression: string }
    }>)[0]
    expect(info.minScale).toBe(LABEL_MIN_SCALE)
    expect(info.labelPlacement).toBe('always-horizontal')
    expect(info.symbol).toMatchObject({ color: '#1f2933', haloColor: '#ffffff' })
    expect(info.labelExpressionInfo.expression).toContain('$feature["NAME"]')
    expect(restoreAudiomLabels(layer)).toBe(true)
    expect(layer.labelingInfo).toEqual([{ kind: 'host' }])
    expect(layer.labelsVisible).toBe(false)
    expect((layer as { __audiomLabelState?: unknown }).__audiomLabelState).toBeUndefined()
  })

  it('hides the floor catalog and a turned-off label toggle', () => {
    const levels = {
      geometryType: 'polygon',
      fields: [{ name: 'NAME' }],
      labelingInfo: [{ kind: 'host-level' }],
      labelsVisible: true
    }
    expect(applyAudiomLabels(levels, VectorStyleMode.Colors, true, { floorCatalog: true })).toBe(true)
    expect(levels.labelsVisible).toBe(false)
    expect(levels.labelingInfo).toEqual([])
    expect(restoreAudiomLabels(levels)).toBe(true)
    expect(levels.labelingInfo).toEqual([{ kind: 'host-level' }])

    const rooms = { ...units, labelsVisible: true }
    expect(applyAudiomLabels(rooms, VectorStyleMode.Colors, false)).toBe(true)
    expect(rooms.labelsVisible).toBe(false)
    expect(rooms.labelingInfo).toEqual([])
  })

  it('uses a light halo when the vector style is hidden', () => {
    const layer: {
      geometryType: string
      fields: Array<{ name: string }>
      displayField: string
      labelingInfo?: unknown
      labelsVisible?: boolean
    } = {
      ...units,
      labelingInfo: undefined,
      labelsVisible: undefined
    }
    expect(applyAudiomLabels(layer, VectorStyleMode.Hidden, true)).toBe(true)
    const info = (layer.labelingInfo as Array<{ symbol: { color: string, haloColor: string } }>)[0]
    expect(info.symbol).toMatchObject({ color: '#ffffff', haloColor: '#000000' })
  })
})

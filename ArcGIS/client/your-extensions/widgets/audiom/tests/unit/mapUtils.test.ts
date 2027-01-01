import {
  combineFilterExpressions,
  combineTimeFilters,
  getSourcesFromConfig,
  getMapImageryLayers,
  audiomConfigToEmbedConfig,
  experienceUrlFromAppId,
  isAudiomConfigValid,
  withoutFloorFilter,
  floorFieldsFromLayers,
  mapConfigFromView
} from '../../src/utils/mapUtils'
import { makeFakeJimuMapView, makeFakeLayer } from '../helpers/fakeJimuMapView'
import { FilterType } from '../../src/setting/enums'
import { MapType } from '@xrnavigation/audiom-embedder/dist/AudiomSource'
import { VisualBaseLayerType } from '../../../../shared/audiom-client/AudiomEmbedConfig'
import { toMutableConfig } from '../../src/setting/configs'
import { makeConfig, makeImmutableConfig, makeSource, makeFilter } from '../helpers/configFactories'

describe('floorFieldsFromLayers', () => {
  it('keeps a shared State filter out of the floor list', () => {
    expect(floorFieldsFromLayers([
      {
        definitionExpression: "State = 'Hawaii'",
        fields: [{ name: 'State' }, { name: 'NAME' }]
      },
      {
        definitionExpression: "State = 'Hawaii'",
        fields: [{ name: 'State' }, { name: 'NAME' }]
      }
    ])).toEqual([])
  })

  it('still treats a shared LEVEL_ID as a floor', () => {
    expect(floorFieldsFromLayers([
      {
        definitionExpression: "LEVEL_ID = '{a}'",
        fields: [{ name: 'LEVEL_ID' }]
      },
      {
        definitionExpression: "LEVEL_ID = '{a}'",
        fields: [{ name: 'LEVEL_ID' }]
      }
    ])).toEqual(['LEVEL_ID'])
  })
})

describe('mapConfigFromView', () => {
  it('loads a shared census filter into the source configuration', () => {
    const tracts = {
      type: 'feature',
      title: 'Tract',
      id: 'tract',
      url: 'https://services.example.com/ACS/FeatureServer',
      layerId: 2,
      visible: true,
      definitionExpression: "State = 'Hawaii'",
      fields: [{ name: 'State' }, { name: 'NAME' }]
    }
    const counties = {
      type: 'feature',
      title: 'County',
      id: 'county',
      url: 'https://services.example.com/ACS/FeatureServer',
      layerId: 1,
      visible: false,
      definitionExpression: "State = 'Hawaii'",
      fields: [{ name: 'State' }, { name: 'NAME' }]
    }
    const layers = [tracts, counties]
    const config = mapConfigFromView({
      center: { latitude: 22.15, longitude: -159.48 },
      zoom: 10,
      map: {
        allLayers: layers,
        layers,
        basemap: { baseLayers: [] }
      }
    } as any)
    expect(config?.sourceConfigs?.map((source) => source.filters?.[0]?.expression)).toEqual([
      "State = 'Hawaii'",
      "State = 'Hawaii'"
    ])
  })
})

describe('withoutFloorFilter', () => {
  const level1 = '{BAE9BBC5-D74F-4B7A-9904-9763AE70CCF2}'

  it('omits the map floor field and keeps every other where', () => {
    expect(withoutFloorFilter(`LEVEL_ID = '${level1}'`)).toBe(`LEVEL_ID = '${level1}'`)
    expect(withoutFloorFilter(`FLOOR_CODE = 'A'`, ['FLOOR_CODE'])).toBeUndefined()
    expect(withoutFloorFilter(
      `((LEVEL_ID = '${level1}') AND (LEVEL_ID IN ('${level1}')))`,
      ['LEVEL_ID']
    )).toBeUndefined()
    expect(withoutFloorFilter(`(STATUS = 1) AND (FLOOR_CODE = 'A')`, ['FLOOR_CODE'])).toBe('(STATUS = 1)')
    expect(withoutFloorFilter('STATUS = 1', ['FLOOR_CODE'])).toBe('STATUS = 1')
  })
})

describe('combineFilterExpressions', () => {
  it('returns undefined when no where filters present', () => {
    expect(combineFilterExpressions([])).toBeUndefined()
    expect(combineFilterExpressions([
      makeFilter({ filterType: FilterType.When, expression: '2024-01-01/2024-12-31' })
    ])).toBeUndefined()
  })

  it('joins multiple where expressions with AND, parenthesized', () => {
    const out = combineFilterExpressions([
      makeFilter({ expression: 'a > 1' }),
      makeFilter({ expression: 'b < 5' })
    ])
    expect(out).toBe('(a > 1) AND (b < 5)')
  })

  it('treats filters without filterType as where (back-compat)', () => {
    const out = combineFilterExpressions([
      { expression: 'x = 1' } as any
    ])
    expect(out).toBe('(x = 1)')
  })

  it('skips empty/whitespace expressions', () => {
    const out = combineFilterExpressions([
      makeFilter({ expression: '   ' }),
      makeFilter({ expression: 'real = 1' })
    ])
    expect(out).toBe('(real = 1)')
  })
})

describe('combineTimeFilters', () => {
  it('returns undefined when no when-filters present', () => {
    expect(combineTimeFilters([])).toBeUndefined()
    expect(combineTimeFilters([
      makeFilter({ filterType: FilterType.Where })
    ])).toBeUndefined()
  })

  it('intersects multiple ISO intervals (latest start, earliest end)', () => {
    const out = combineTimeFilters([
      makeFilter({ filterType: FilterType.When, expression: '2024-01-01T00:00:00Z/2024-12-31T00:00:00Z' }),
      makeFilter({ filterType: FilterType.When, expression: '2024-06-01T00:00:00Z/2025-06-01T00:00:00Z' })
    ])
    expect(out).toBeDefined()
    expect(out!.start).toBe(new Date('2024-06-01T00:00:00Z').getTime())
    expect(out!.end).toBe(new Date('2024-12-31T00:00:00Z').getTime())
  })
})

describe('getSourcesFromConfig', () => {
  it('returns [] when no sourceConfigs', () => {
    expect(getSourcesFromConfig(makeConfig({ sourceConfigs: [] }))).toEqual([])
  })

  it('skips sources with no sourceUrl', () => {
    const cfg = makeConfig({ sourceConfigs: [makeSource({ sourceUrl: undefined })] })
    expect(getSourcesFromConfig(cfg)).toEqual([])
  })

  it('skips disabled sources', () => {
    const cfg = makeConfig({
      sourceConfigs: [
        makeSource({ source: 'on', enabled: true, sourceUrl: 'https://x/1' }),
        makeSource({ source: 'off', enabled: false, sourceUrl: 'https://x/2' })
      ]
    })
    const out = getSourcesFromConfig(cfg)
    expect(out.map(s => s.source)).toEqual(['on'])
  })

  it('builds an AudiomSource from each enabled source', () => {
    const cfg = makeConfig({
      sourceConfigs: [makeSource({
        source: 'a', name: 'Layer A',
        sourceUrl: 'https://x/0', mapType: MapType.Heatmap
      })]
    })
    const out = getSourcesFromConfig(cfg)
    expect(out).toHaveLength(1)
    expect(out[0].url).toBe('https://x/0')
    expect(out[0].mapType).toBe(MapType.Heatmap)
  })
})

const TREE_ITEM_ID = 'cbd2f9848c4849c89dae5fcb6a31dc45'
const TREE_EXPERIENCE_URL = `https://experience.arcgis.com/experience/${TREE_ITEM_ID}`

describe('experienceUrlFromAppId', () => {
  it('returns the ArcGIS Online experience URL for a 32-character item id', () => {
    expect(experienceUrlFromAppId(TREE_ITEM_ID)).toBe(TREE_EXPERIENCE_URL)
  })

  it('keeps an uppercase item id in the URL', () => {
    const id = TREE_ITEM_ID.toUpperCase()
    expect(experienceUrlFromAppId(id)).toBe(`https://experience.arcgis.com/experience/${id}`)
  })

  it.each([
    ['1'],
    ['2'],
    [''],
    ['https://example.com/config.json'],
    ['cbd2f9848c4849c89dae5fcb6a31dc4'],
    ['cbd2f9848c4849c89dae5fcb6a31dc4g']
  ])('returns nothing for %j', (appId) => {
    expect(experienceUrlFromAppId(appId)).toBeUndefined()
  })

  it('returns nothing when the app id is missing', () => {
    expect(experienceUrlFromAppId(undefined)).toBeUndefined()
    expect(experienceUrlFromAppId(null)).toBeUndefined()
  })
})

describe('audiomConfigToEmbedConfig', () => {
  it('produces an embed config with safe defaults when fields are missing', () => {
    const cfg = makeConfig({
      // explicit clears so we exercise DEFAULT_CONFIG fallbacks
      centerLatitude: undefined,
      centerLongitude: undefined,
      zoom: undefined,
      stepSize: undefined,
      stepSizeUnit: undefined,
      title: undefined
    })
    const embed = audiomConfigToEmbedConfig(cfg, undefined)
    expect(embed).toBeDefined()
    // Should be serializable to a URL without throwing
    const url = embed.toUrl(cfg.baseUrl ?? 'https://example.com')
    expect(typeof url).toBe('string')
    expect(url.startsWith(cfg.baseUrl!)).toBe(true)
  })

  it('encodes special characters in user-supplied title', () => {
    const cfg = makeConfig({ title: '<script>"&\u00e9' })
    const embed = audiomConfigToEmbedConfig(cfg, undefined)
    const url = embed.toUrl(cfg.baseUrl!)
    // Raw script tag must not appear unescaped in the URL
    expect(url).not.toContain('<script>')
    expect(url).not.toContain('"&')
  })

  it('serializes visualBaseLayers when provided with positions', () => {
    const cfg = makeConfig({
      visualBaseLayers: [{
        url: 'https://x/img.png',
        position: '[[-1,1],[1,1],[1,-1],[-1,-1]]'
      }]
    })
    const embed = audiomConfigToEmbedConfig(cfg, undefined)
    const params = embed.toQueryParams()
    expect(params.visualbaselayer0).toBe('https://x/img.png')
    expect(params.visualbaselayerposition0).toBe('[[-1,1],[1,1],[1,-1],[-1,-1]]')
    expect(params.visualbaselayerposition0).not.toContain('[object Object]')
  })

  it('omits hidden visual base layers after resolve', async () => {
    const cfg = makeConfig({
      visualBaseLayers: [
        { url: 'https://x/shown.png', visible: true },
        { url: 'https://x/hidden.png', visible: false }
      ]
    })
    const embed = audiomConfigToEmbedConfig(cfg, undefined)
    await embed.resolveVisualBaseLayers()
    const params = embed.toQueryParams()
    expect(params.visualbaselayer0).toBe('https://x/shown.png')
    expect(params.visualbaselayer1).toBeUndefined()
    expect(JSON.stringify(params)).not.toContain('hidden.png')
  })

  it('serializes Immutable visualBaseLayer positions as JSON after a deep copy', () => {
    const cfg = toMutableConfig(makeImmutableConfig({
      visualBaseLayers: [{
        url: 'https://x/img.png',
        position: '[[-92.9,47.1],[-86.6,47.1],[-86.6,42.4],[-92.9,42.4]]'
      }]
    }))
    const embed = audiomConfigToEmbedConfig(cfg, undefined)
    const params = embed.toQueryParams()
    expect(params.visualbaselayerposition0).toBe('[[-92.9,47.1],[-86.6,47.1],[-86.6,42.4],[-92.9,42.4]]')
    expect(params.visualbaselayerposition0).not.toBe('[object Object]')
  })

  it('passes image-server rendering params through for a live export', () => {
    const cfg = makeConfig({
      visualBaseLayers: [{
        url: 'https://example.com/World/ImageServer',
        type: VisualBaseLayerType.ImageServer,
        exportParams: { interpolation: 'RSP_NearestNeighbor' }
      }]
    })
    const params = audiomConfigToEmbedConfig(cfg, undefined).toQueryParams()
    expect(params.visualbaselayer0).toBe('https://example.com/World/ImageServer')
    expect(params.visualbaselayertype0).toBe('imageServer')
    expect(params.visualbaselayerparams0).toBe('{"interpolation":"RSP_NearestNeighbor"}')
  })

  it('omits visualBaseLayers when empty', () => {
    const cfg = makeConfig({ visualBaseLayers: [] })
    const embed = audiomConfigToEmbedConfig(cfg, undefined)
    expect(embed).toBeDefined()
  })

  it('puts a passed experience URL on the embed query', () => {
    const cfg = makeConfig()
    const embed = audiomConfigToEmbedConfig(cfg, undefined, TREE_EXPERIENCE_URL)
    expect(embed.additionalParams?.experience).toBe(TREE_EXPERIENCE_URL)
    expect(embed.toQueryParams().experience).toBe(TREE_EXPERIENCE_URL)
    expect(embed.toUrl(cfg.baseUrl)).toContain(
      `experience=${encodeURIComponent(TREE_EXPERIENCE_URL)}`
    )
  })

  it('omits experience when no URL is passed', () => {
    const embed = audiomConfigToEmbedConfig(makeConfig(), undefined)
    expect(embed.additionalParams?.experience).toBeUndefined()
    expect(embed.toQueryParams().experience).toBeUndefined()
    expect(embed.toUrl()).not.toContain('experience=')
  })

  it('omits experience when the URL is empty', () => {
    const embed = audiomConfigToEmbedConfig(makeConfig(), undefined, '')
    expect(embed.toQueryParams().experience).toBeUndefined()
  })
})

describe('getMapImageryLayers', () => {
  it('returns imagery service urls and skips layers without one', () => {
    const map = makeFakeJimuMapView({
      baseLayers: [
        makeFakeLayer({ type: 'imagery', title: 'World Imagery', url: ' https://example.com/World/ImageServer ' })
      ],
      layers: [
        makeFakeLayer({ type: 'imagery', title: '  ', url: 'https://example.com/NamedById/ImageServer' }),
        makeFakeLayer({ type: 'imagery', title: 'Missing URL' }),
        makeFakeLayer({ type: 'tile', title: 'Streets', url: 'https://example.com/Streets' }),
        makeFakeLayer({
          type: 'imagery-tile',
          title: 'Cached NAIP',
          url: 'https://example.com/Cached/ImageServer',
          renderingRule: { toJSON: () => ({ rasterFunction: 'Stretch' }) },
          interpolation: 'nearest'
        })
      ]
    }).view.map as unknown as __esri.Map
    ;(map.allLayers.toArray()[1] as { id?: string }).id = 'ndvi-id'

    expect(getMapImageryLayers(map)).toEqual([
      {
        url: 'https://example.com/World/ImageServer',
        name: 'World Imagery',
        visible: true
      },
      {
        url: 'https://example.com/NamedById/ImageServer',
        name: 'ndvi-id',
        visible: true
      },
      {
        url: 'https://example.com/Cached/ImageServer',
        name: 'Cached NAIP',
        visible: true,
        exportParams: {
          renderingRule: '{"rasterFunction":"Stretch"}',
          interpolation: 'RSP_NearestNeighbor'
        }
      }
    ])
    expect(getMapImageryLayers(undefined)).toEqual([])
  })
})

describe('isAudiomConfigValid', () => {
  it('is false without an apiKey', () => {
    expect(isAudiomConfigValid(makeConfig({ apiKey: '' }))).toBe(false)
    expect(isAudiomConfigValid(makeConfig({ apiKey: '   ' }))).toBe(false)
  })

  it('is true for a clean config with apiKey', () => {
    expect(isAudiomConfigValid(makeConfig({ apiKey: 'k' }))).toBe(true)
  })

  it('is false when baseUrl is malicious', () => {
    expect(isAudiomConfigValid(makeConfig({ apiKey: 'k', baseUrl: 'javascript:alert(1)' }))).toBe(false)
  })

  it('is false when latitude is out of range', () => {
    expect(isAudiomConfigValid(makeConfig({ apiKey: 'k', centerLatitude: 99 }))).toBe(false)
  })
})

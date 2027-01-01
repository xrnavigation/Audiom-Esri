import { bindPlaceRules, bindVisiblePlaces, disableNativePopup, featureDetails, graphicIsRendered, graphicName, hitFeatureData, hitFeatureName, hitFeatureNames, namesAtPoint, renderedGraphic, resolvePopupTitle, roomUnderHit, type MountedMapView } from '../../src/runtime/esriMapSurface'

describe('disableNativePopup', () => {
  it('turns click-to-open off and closes one that is already open', () => {
    const closePopup = jest.fn()
    const view: MountedMapView = {
      popupEnabled: true,
      closePopup,
      popup: { visible: true }
    }

    disableNativePopup(view)

    expect(view.popupEnabled).toBe(false)
    expect(closePopup).toHaveBeenCalled()
  })

  it('closes through popup.close when the view has no closePopup', () => {
    const close = jest.fn()
    const view: MountedMapView = {
      popup: { visible: true, close }
    }

    disableNativePopup(view)

    expect(view.popupEnabled).toBe(false)
    expect(close).toHaveBeenCalled()
  })

  it('does nothing when the view has no popup', () => {
    expect(() => disableNativePopup({})).not.toThrow()
  })
})

describe('hitFeatureName', () => {
  it('uses the layer display field, then a name, and never the object id', () => {
    expect(hitFeatureName({
      attributes: { OBJECTID: 4, title: 'River Walk' },
      layer: { objectIdField: 'OBJECTID', displayField: 'title' }
    })).toBe('River Walk')
    expect(hitFeatureName({
      attributes: { OBJECTID: 4, Name: 'City Park' },
      layer: { objectIdField: 'OBJECTID' }
    })).toBe('City Park')
    expect(hitFeatureName({
      attributes: { OBJECTID: 9 },
      layer: { objectIdField: 'OBJECTID' }
    })).toBeNull()
    expect(hitFeatureName({
      attributes: { OBJECTID: 9 },
      layer: { objectIdField: 'OBJECTID', title: 'Parks' }
    })).toBe('Parks')
  })

  it('skips the avatar and repeats of the same name', () => {
    expect(hitFeatureNames({
      results: [
        { graphic: { attributes: { audiomAvatar: true, name: 'You' } } },
        { graphic: { attributes: { name: 'Trail' } } },
        { graphic: { attributes: { name: 'Trail' } } },
        { graphic: { attributes: { name: '  ' } } }
      ]
    })).toEqual(['Trail'])
  })
})

describe('resolvePopupTitle', () => {
  it('fills the layer popup title with attribute values', () => {
    expect(resolvePopupTitle({
      attributes: { PLOT: '12A', OWNER: 'Smith' },
      layer: { popupTemplate: { title: 'Plot {PLOT}' } }
    })).toBe('Plot 12A')
  })

  it('rejects an unresolved Arcade expression title', () => {
    expect(resolvePopupTitle({
      attributes: { PLOT: '12A' },
      layer: { popupTemplate: { title: '{expression/expr0}' } }
    })).toBeNull()
  })

  it('returns null without a popup template', () => {
    expect(resolvePopupTitle({ attributes: { PLOT: '12A' }, layer: { title: 'Layer' } })).toBeNull()
  })

  it('rejects a popup title that is only the layer name when its field is empty', () => {
    expect(resolvePopupTitle({
      attributes: {},
      layer: {
        title: 'US States and Territories',
        popupTemplate: { title: 'US States and Territories: {Name}' }
      }
    })).toBeNull()
  })

  it('rejects a static title that is only the layer name', () => {
    expect(resolvePopupTitle({
      attributes: { PLOT: '12A' },
      layer: { popupTemplate: { title: 'percentImpervious_allMP_compare_raip' } }
    })).toBeNull()
  })
})

describe('graphicName', () => {
  it('uses a name-like string column when there is no standard name', () => {
    expect(graphicName({
      attributes: { OBJECTID: 7, MP_NAME: 'North Basin', percentImpervious: 42 },
      layer: { objectIdField: 'OBJECTID', title: 'percentImpervious_allMP_compare_raip' }
    })).toBe('North Basin')
  })

  it('falls back to any string column, never the layer title', () => {
    expect(graphicName({
      attributes: { OBJECTID: 7, watershed: 'Elk Creek', percentImpervious: 42 },
      layer: { objectIdField: 'OBJECTID', title: 'percentImpervious_allMP_compare_raip' }
    })).toBe('Elk Creek')
  })

  it('uses the warning subject, not the layer id', () => {
    expect(graphicName({
      attributes: { OBJECTID: 53, Event: 'Wind Advisory', Uid: '1a29a0403e7-layer-2-53' },
      layer: { id: '1a29a0403e7-layer-2', title: 'Events Ordered by Size and Severity', displayField: 'Event', objectIdField: 'OBJECTID' }
    })).toBe('Wind Advisory')
  })

  it('returns null when the feature has no string column', () => {
    expect(graphicName({
      attributes: { OBJECTID: 7, percentImpervious: 42 },
      layer: { objectIdField: 'OBJECTID', title: 'percentImpervious_allMP_compare_raip' }
    })).toBeNull()
  })
})

describe('namesAtPoint', () => {
  it('names each visible layer from its display field and skips a hidden layer', async () => {
    const zones = {
      id: 'zones',
      title: 'Public Forecast Zones',
      type: 'feature',
      visible: true,
      displayField: 'Name',
      objectIdField: 'OBJECTID',
      createQuery () { return {} },
      queryFeatures () {
        return Promise.resolve({
          features: [{
            attributes: { OBJECTID: 9, Name: 'Northern Perkins' },
            geometry: { rings: [[[-102.4, 45.1], [-102.2, 45.1], [-102.2, 45.2], [-102.4, 45.1]]] }
          }]
        })
      }
    }
    const states = {
      id: 'states',
      title: 'US States and Territories',
      type: 'feature',
      visible: true,
      displayField: 'Name',
      objectIdField: 'OBJECTID',
      createQuery () { return {} },
      queryFeatures () {
        return Promise.resolve({
          features: [{
            attributes: { OBJECTID: 46, Name: 'South Dakota' },
            geometry: { rings: [[[-104, 43], [-98, 43], [-98, 46], [-104, 46], [-104, 43]]] }
          }]
        })
      }
    }
    const hidden = {
      id: 'events',
      title: 'Events Ordered by Size and Severity',
      type: 'feature',
      visible: false,
      displayField: 'Event',
      createQuery () { return {} },
      queryFeatures () {
        return Promise.resolve({ features: [{ attributes: { Event: 'Wind Advisory' } }] })
      }
    }
    const names = await namesAtPoint({
      map: { allLayers: { forEach (fn: (layer: unknown) => void) { fn(states); fn(zones); fn(hidden) } } }
    } as unknown as MountedMapView, -102.3, 45.13)
    expect(names).toEqual(['South Dakota', 'Northern Perkins'])
  })

  it('does not ask a name layer for Event, which rejects the whole query', async () => {
    const ring = (size: number) => [[-102.3 - size, 45.13 - size], [-102.3 + size, 45.13 - size], [-102.3 + size, 45.13 + size], [-102.3 - size, 45.13 + size], [-102.3 - size, 45.13 - size]]
    const layer = (
      id: string,
      displayField: string,
      fields: string[],
      name: string,
      size: number
    ) => ({
      id,
      title: id,
      type: 'feature',
      visible: true,
      displayField,
      objectIdField: 'OBJECTID',
      fields: fields.map((field) => ({ name: field })),
      createQuery () { return {} },
      queryFeatures (query: { outFields?: string[] }) {
        const asked = query.outFields || []
        if (asked.some((field) => field !== '*' && !fields.includes(field))) {
          return Promise.reject(new Error(`invalid outFields ${asked.join(',')}`))
        }
        return Promise.resolve({
          features: [{
            attributes: { OBJECTID: 1, [displayField]: name },
            geometry: { rings: [ring(size)] }
          }]
        })
      }
    })
    const names = await namesAtPoint({
      map: {
        allLayers: {
          forEach (fn: (layer: unknown) => void) {
            fn(layer('states', 'Name', ['OBJECTID', 'Name'], 'South Dakota', 2))
            fn(layer('events', 'Event', ['OBJECTID', 'Event'], 'Wind Advisory', 0.2))
            fn(layer('zones', 'Name', ['OBJECTID', 'Name'], 'Northern Perkins', 0.05))
          }
        }
      }
    } as unknown as MountedMapView, -102.3, 45.13)
    expect(names).toEqual(['South Dakota', 'Wind Advisory', 'Northern Perkins'])
  })

  it('names only the floor the view is drawing, not hidden floors or hidden layers', async () => {
    const level1 = '{LEVEL-1}'
    const asked: string[] = []
    const ring = (size: number) => [[-117.2, 34.05], [-117.2 + size, 34.05], [-117.2 + size, 34.05 + size], [-117.2, 34.05]]
    const layer = (
      id: string,
      displayField: string,
      rows: Array<{ name: string, level?: string }>,
      visible = true
    ) => ({
      id,
      title: id,
      type: 'feature',
      visible,
      displayField,
      objectIdField: 'OBJECTID',
      fields: [{ name: 'OBJECTID' }, { name: displayField }, { name: 'LEVEL_ID' }],
      createQuery () { return {} },
      queryFeatures (query: { where?: string }) {
        asked.push(`${id}:${query.where || ''}`)
        // Ignore the where, as a layer query does when the floor filter is
        // only on the layer view. The caller has to drop the other floors.
        return Promise.resolve({
          features: rows.map((row, index) => ({
            attributes: {
              OBJECTID: index + 1,
              [displayField]: row.name,
              LEVEL_ID: row.level
            },
            geometry: { rings: [ring(0.01 + index)] }
          }))
        })
      }
    })
    const names = await namesAtPoint({
      map: {
        allLayers: {
          forEach (fn: (layer: unknown) => void) {
            fn(layer('Levels', 'NAME', [
              { name: 'Level 1', level: level1 },
              { name: 'Level 2', level: '{LEVEL-2}' },
              { name: 'Level 3', level: '{LEVEL-3}' }
            ]))
            fn(layer('Units', 'NAME', [
              { name: 'L1 Corridor', level: level1 },
              { name: 'L2 Corridor', level: '{LEVEL-2}' },
              { name: 'L3 Corridor', level: '{LEVEL-3}' }
            ]))
            fn(layer('Sites', 'NAME', [{ name: 'Esri Campus', level: level1 }], false))
          }
        }
      },
      whenLayerView: async () => ({
        filter: { where: `LEVEL_ID = '${level1}'` }
      })
    } as unknown as MountedMapView, -117.195, 34.056)
    expect(names.sort()).toEqual(['L1 Corridor', 'Level 1'])
    expect(asked.every((where) => where.includes(level1))).toBe(true)
    expect(asked.some((where) => where.startsWith('Sites:'))).toBe(false)
  })

  it('uses the floor the legend is drawing when the layer view will not report its filter', async () => {
    const level1 = '{LEVEL-1}'
    const rows = [
      { NAME: 'L1 Corridor', LEVEL_ID: level1 },
      { NAME: 'L2 Corridor', LEVEL_ID: '{LEVEL-2}' }
    ]
    const units = {
      id: 'Units',
      title: 'Units',
      type: 'feature',
      visible: true,
      displayField: 'NAME',
      fields: [{ name: 'NAME' }, { name: 'LEVEL_ID' }],
      createQuery () { return {} },
      queryFeatures () {
        return Promise.resolve({
          features: rows.map((attributes, index) => ({
            attributes: { OBJECTID: index + 1, ...attributes },
            geometry: { rings: [[[-117.2, 34.05], [-117.19, 34.05], [-117.19, 34.06], [-117.2, 34.05]]] }
          }))
        })
      }
    }
    bindVisiblePlaces(async () => `LEVEL_ID = '${level1}'`, () => false)
    try {
      const names = await namesAtPoint({
        map: { allLayers: { forEach (fn: (layer: unknown) => void) { fn(units) } } }
      } as unknown as MountedMapView, -117.195, 34.056)
      expect(names).toEqual(['L1 Corridor'])
    } finally {
      bindVisiblePlaces(null)
    }
  })

  it('does not add the floor the rules file leaves unnamed', async () => {
    const level1 = '{LEVEL-1}'
    const layer = (
      id: string,
      rows: Array<Record<string, unknown>>
    ) => ({
      id,
      title: id,
      type: 'feature',
      visible: true,
      displayField: 'NAME',
      objectIdField: 'OBJECTID',
      fields: [{ name: 'NAME' }, { name: 'USE_TYPE' }, { name: 'LEVEL_ID' }],
      createQuery () { return {} },
      queryFeatures () {
        return Promise.resolve({
          features: rows.map((attributes, index) => ({
            attributes: { OBJECTID: index + 1, ...attributes },
            geometry: { rings: [[[-117.2, 34.05], [-117.19, 34.05], [-117.19, 34.06], [-117.2, 34.05]]] }
          }))
        })
      }
    })
    // The indoor rules name a corridor and exclude Level. The floor catalog
    // has no USE_TYPE, so no rule matches and the embed does not say it.
    bindPlaceRules(async (_layer, rows) => rows.map((row) =>
      row.USE_TYPE === 'Corridor' ? { name: row.NAME, ruleType: 'walkway' } : null
    ))
    try {
      const names = await namesAtPoint({
        map: {
          allLayers: {
            forEach (fn: (layer: unknown) => void) {
              fn(layer('Levels', [{ NAME: 'Level 1', LEVEL_ID: level1 }]))
              fn(layer('Units', [
                { NAME: 'L1 Corridor', USE_TYPE: 'Corridor', LEVEL_ID: level1 },
                { NAME: 'Level plate', USE_TYPE: 'Level', LEVEL_ID: level1 }
              ]))
            }
          }
        },
        whenLayerView: async () => ({ filter: { where: `LEVEL_ID = '${level1}'` } })
      } as unknown as MountedMapView, -117.195, 34.056)
      expect(names).toEqual(['L1 Corridor'])
    } finally {
      bindPlaceRules(null)
    }
  })
})

describe('hitFeatureData', () => {
  it('prefers the dynamic popup title and skips the avatar graphic', () => {
    expect(hitFeatureData({
      results: [
        { graphic: { attributes: { audiomAvatar: true } } },
        { graphic: { attributes: { NAME: 'Trailhead', val: 5 }, layer: { popupTemplate: { title: '{NAME}' } } } }
      ]
    })).toEqual({ name: 'Trailhead', attributes: { NAME: 'Trailhead', val: 5 } })
  })
})

describe('featureDetails', () => {
  it('queries the layer by object id for the hidden name column', async () => {
    const queryFeatures = jest.fn().mockResolvedValue({
      features: [{ attributes: { OBJECTID: 7, OWNER: 'CITY OF MANASSAS PARK', percentImpervious: 42 } }]
    })
    const details = await featureDetails({
      attributes: { OBJECTID: 7, percentImpervious: 42 },
      layer: { objectIdField: 'OBJECTID', title: 'percentImpervious_allMP_compare_raip', queryFeatures }
    })
    expect(queryFeatures).toHaveBeenCalledWith({
      objectIds: [7],
      outFields: ['*'],
      returnGeometry: false
    })
    expect(details.name).toBe('CITY OF MANASSAS PARK')
    expect(details.attributes).toEqual({ OBJECTID: 7, OWNER: 'CITY OF MANASSAS PARK', percentImpervious: 42 })
  })

  it('does not query when the hit already names the plot', async () => {
    const queryFeatures = jest.fn()
    const details = await featureDetails({
      attributes: { OBJECTID: 7, NAME: 'North Basin' },
      layer: { objectIdField: 'OBJECTID', queryFeatures }
    })
    expect(queryFeatures).not.toHaveBeenCalled()
    expect(details.name).toBe('North Basin')
  })

  it('keeps the hit-test attributes when the query is rejected', async () => {
    const details = await featureDetails({
      attributes: { OBJECTID: 7, percentImpervious: 42 },
      layer: { objectIdField: 'OBJECTID', queryFeatures: jest.fn().mockRejectedValue(new Error('denied')) }
    })
    expect(details.attributes).toEqual({ OBJECTID: 7, percentImpervious: 42 })
    expect(details.name).toBeNull()
  })
})

describe('roomUnderHit', () => {
  it('returns a painted heatmap parcel that has no use type', async () => {
    const details = await roomUnderHit({
      results: [
        { graphic: { attributes: { OBJECTID: 1 }, layer: { title: 'Imagery', renderer: { type: 'simple' } } } },
        {
          graphic: {
            attributes: { OBJECTID: 7, MP_NAME: 'North Basin', percentImpervious: 42 },
            layer: {
              objectIdField: 'OBJECTID',
              renderer: { type: 'class-breaks' },
              __audiomOriginalRenderer: { type: 'simple' }
            }
          }
        }
      ]
    })
    expect(details?.name).toBe('North Basin')
    expect(details?.attributes?.percentImpervious).toBe(42)
  })

  it('prefers the room under a floor polygon', async () => {
    const details = await roomUnderHit({
      results: [
        {
          graphic: {
            attributes: { USE_TYPE: 'Level', NAME: 'Level 1' },
            layer: { renderer: { type: 'simple' }, __audiomOriginalRenderer: {} }
          }
        },
        {
          graphic: {
            attributes: { USE_TYPE: 'Office', NAME: '201A' },
            layer: { renderer: { type: 'unique-value' } }
          }
        }
      ]
    })
    expect(details?.name).toBe('201A')
  })

  it('does not treat the floor catalog as a plot', async () => {
    const details = await roomUnderHit({
      results: [
        {
          graphic: {
            attributes: { USE_TYPE: 'Level', NAME: 'Level 1' },
            layer: { renderer: { type: 'simple' }, __audiomOriginalRenderer: {} }
          }
        }
      ]
    })
    expect(details).toBeNull()
  })
})

describe('graphicIsRendered', () => {
  it('accepts a feature Audiom painted and rejects the visual base layer', () => {
    expect(graphicIsRendered({
      attributes: { OBJECTID: 7 },
      layer: { __audiomOriginalRenderer: { type: 'simple' }, renderer: { type: 'class-breaks' } }
    })).toBe(true)
    expect(graphicIsRendered({
      attributes: { OBJECTID: 7 },
      layer: { renderer: { type: 'unique-value' } }
    })).toBe(true)
    expect(graphicIsRendered({
      attributes: { OBJECTID: 7 },
      layer: { renderer: { type: 'heatmap' } }
    })).toBe(true)
    expect(graphicIsRendered({
      attributes: { OBJECTID: 7, OWNER: 'CITY OF MANASSAS PARK' },
      layer: { title: 'Visual base', renderer: { type: 'simple' } }
    })).toBe(false)
    expect(graphicIsRendered({ attributes: { audiomAvatar: true }, layer: { __audiomOriginalRenderer: {} } })).toBe(false)
    expect(graphicIsRendered({ attributes: { OBJECTID: 1 } })).toBe(false)
  })

  it('picks the painted feature under a visual base graphic', () => {
    const painted = {
      attributes: { OBJECTID: 3, OWNER: 'AMERICAN BUILDING CORPORATION II' },
      layer: { __audiomOriginalRenderer: { type: 'simple' }, renderer: { type: 'class-breaks' } }
    }
    expect(renderedGraphic({
      results: [
        { graphic: { attributes: { audiomAvatar: true }, layer: { renderer: { type: 'simple' } } } },
        { graphic: { attributes: { OBJECTID: 1 }, layer: { title: 'Visual base', renderer: { type: 'simple' } } } },
        { graphic: painted }
      ]
    })).toBe(painted)
    expect(renderedGraphic({
      results: [
        { graphic: { attributes: { OBJECTID: 1 }, layer: { renderer: { type: 'simple' } } } }
      ]
    })).toBeNull()
  })
})

import { hitRecord, navigationFence, needsSpeechCoverage, neighborhoodAround, snapshotFeaturesFromMapView, snapshotFromMapView, snapshotRecords, stepTarget, type MapSnapshot } from '../../src/runtime/mapSnapshot'
import { setMapModuleLoader } from '../../src/runtime/esriMapSurface'
import { webMercatorToLonLat } from '../../src/runtime/spatialReference'
import * as fs from 'fs'
import * as path from 'path'

/** The Hawaii Census tract layer the browser tests serve, as its service publishes it. */
const HAWAII = path.join(__dirname, '../../../../../../../e2e/fixtures/hawaii-census')
function hawaiiFixture (name: string) {
  return JSON.parse(fs.readFileSync(path.join(HAWAII, name), 'utf8'))
}

/** The tract layer with its first three tracts, projected to longitude and latitude as the query returns them. */
function hawaiiTractLayer () {
  const service = hawaiiFixture('tract-layer.json')
  const page = hawaiiFixture('tract-query-first-3.json')
  const features = page.features.map((feature: { attributes: Record<string, unknown>, geometry: { rings: number[][][] } }) => ({
    attributes: feature.attributes,
    geometry: {
      rings: feature.geometry.rings.map((ring) => ring.map(([x, y]) => {
        const point = webMercatorToLonLat(x, y)
        return [point.longitude, point.latitude]
      }))
    }
  }))
  return {
    id: 'tracts',
    title: service.name,
    type: 'feature',
    visible: true,
    geometryType: 'polygon',
    objectIdField: service.objectIdField,
    displayField: service.displayField,
    fields: service.fields,
    features
  }
}

/** Every record across the snapshot's sources, with the source each came from. */
function records (snapshot: MapSnapshot) {
  return snapshotRecords(snapshot).map((record) => ({ ...record, sourceId: record.key.backingLayerId }))
}

describe('map snapshot', () => {
  it('gives a hit-tested graphic the same record the snapshot carries for it', () => {
    const feature = {
      attributes: { OBJECTID: 7, NAME: 'Restroom', USE_TYPE: 'restroom', AREA: 12 },
      geometry: { rings: [[[-117.2, 34.05], [-117.19, 34.05], [-117.19, 34.06], [-117.2, 34.05]]] }
    }
    const layer = { id: 'units', title: 'Units', type: 'feature', visible: true, geometryType: 'polygon', objectIdField: 'OBJECTID' }
    const mapTypes = [{ id: 'units', title: 'Units', mapType: 'indoor', rulesFileUrl: 'https://audiom.net/rules/indoor.json' }]
    const snapshot = snapshotFromMapView({
      map: { allLayers: { forEach (fn) { fn({ ...layer, features: [feature] }) } } }
    }, 'widget-1', mapTypes)
    const [carried] = snapshotRecords(snapshot)
    expect(carried.key).toEqual({ mainDataSourceId: 'widget-1', backingLayerId: 'units', recordId: '7' })
    // The hit's geometry is in the view's projection and is not sent.
    const projected = { ...feature, geometry: { rings: [[[-13046000, 4036000], [-13045900, 4036000], [-13045900, 4036100], [-13046000, 4036000]]] } }
    expect(hitRecord('widget-1', layer, projected, mapTypes)).toEqual({ ...carried, geometry: null })
  })

  it('describes the existing map without creating a page', () => {
    const snapshot = snapshotFromMapView({
      map: {
        allLayers: {
          forEach (fn) {
            fn({ id: 'rooms', title: 'Rooms', type: 'feature', visible: true, geometryType: 'polygon' })
            fn({ id: 'tiles', title: 'Tiles', type: 'tile', visible: true })
          }
        }
      }
    }, 'map-1')

    expect(snapshot.sources.map((source) => source.name)).toEqual(['Rooms'])
    expect(snapshot.sources.map((source) => source.disposition)).toEqual([
      'bound'
    ])
    expect(records(snapshot)).toHaveLength(0)
    // The contract names Travel `standard`.
    expect(snapshot.sources[0].mapType).toBe('standard')
  })

  it('marks a configured service as a heatmap', () => {
    const snapshot = snapshotFromMapView({
      map: {
        allLayers: {
          forEach (fn) {
            fn({
              id: 'impervious',
              title: 'Impervious',
              type: 'feature',
              visible: true,
              geometryType: 'polygon',
              url: 'https://gis.example/FeatureServer/0'
            })
          }
        }
      }
    }, 'map-1', [{
      url: 'https://gis.example/FeatureServer/0',
      mapType: 'heatmap'
    }])

    expect(snapshot.sources[0].mapType).toBe('heatmap')
  })

  it('uses the only configured heatmap when the layer id does not match', () => {
    const snapshot = snapshotFromMapView({
      map: {
        allLayers: {
          forEach (fn) {
            fn({
              id: 'layer-from-experience-builder',
              title: 'percentImpervious_allMP_compare_nai',
              type: 'feature',
              visible: true,
              geometryType: 'polygon'
            })
          }
        }
      }
    }, 'map-1', [{
      id: 'dataSource_1',
      title: 'Impervious',
      mapType: 'heatmap'
    }])

    expect(snapshot.sources[0].mapType).toBe('heatmap')
  })

  it('lists source configurations and follows their visibility, not the service folder', () => {
    const units = {
      id: 'units',
      title: 'Units',
      type: 'feature',
      visible: false,
      geometryType: 'polygon',
      url: 'https://services.example/FeatureServer/1'
    }
    const snapshot = snapshotFromMapView({
      map: {
        allLayers: {
          forEach (fn) {
            fn({
              id: 'wfl1',
              title: 'ArcGIS Indoors Sample Data WFL1',
              type: 'group',
              visible: true,
              layers: { forEach () { /* children are also in allLayers */ } }
            })
            fn({
              id: 'levels',
              title: 'Levels',
              type: 'feature',
              visible: true,
              geometryType: 'polygon',
              url: 'https://services.example/FeatureServer/2'
            })
            fn(units)
            fn({
              id: 'sites',
              title: 'Sites',
              type: 'feature',
              visible: true,
              geometryType: 'polygon',
              url: 'https://services.example/FeatureServer/4'
            })
          }
        }
      }
    }, 'map-1', [
      { id: 'levels', title: 'Levels', url: 'https://services.example/FeatureServer/2', enabled: true, mapType: 'indoor' },
      { id: 'units', title: 'Units', url: 'https://services.example/FeatureServer/1', enabled: true, mapType: 'indoor' },
      { id: 'sites', title: 'Sites', url: 'https://services.example/FeatureServer/4', enabled: false, mapType: 'indoor' }
    ])

    expect(snapshot.sources.map((source) => source.name).sort()).toEqual(['Levels', 'Sites', 'Units'])
    expect(snapshot.sources.find((source) => source.name === 'Levels')?.disposition).toBe('bound')
    expect(snapshot.sources.find((source) => source.name === 'Units')?.disposition).toBe('bound')
    // A configuration with its eye off stays in the legend; the runtime is told it is unavailable.
    expect(snapshot.sources.find((source) => source.name === 'Sites')?.disposition).toBe('bound')
    expect(snapshot.unavailable).toEqual(['sites'])
    expect(units.visible).toBe(true)
  })

  it('counts features on a source configuration whose eye is off', () => {
    const snapshot = snapshotFromMapView({
      map: {
        allLayers: {
          forEach (fn) {
            fn({
              id: 'sites',
              title: 'Sites',
              type: 'feature',
              visible: false,
              geometryType: 'polygon',
              features: [{
                attributes: { OBJECTID: 1, NAME: 'Esri' },
                geometry: { rings: [[[-117.2, 34.05], [-117.19, 34.05], [-117.19, 34.06], [-117.2, 34.05]]] }
              }]
            })
          }
        }
      }
    }, 'map-1', [
      { id: 'sites', title: 'Sites', enabled: false, mapType: 'indoor' }
    ])

    expect(snapshot.sources[0].disposition).toBe('bound')
    expect(snapshot.sources[0].recordCount).toBe(1)
    expect(records(snapshot)).toHaveLength(1)
    // Not navigable: sent as available false in setEffectiveState.
    expect(snapshot.unavailable).toEqual(['sites'])
  })

  it('queries an enabled indoor layer that is hidden until it loads', async () => {
    const units: {
      id: string
      title: string
      visible: boolean
      type?: string
      geometryType?: string
      when: () => Promise<void>
      createQuery?: () => Record<string, unknown>
      queryFeatures?: () => Promise<{ features: unknown[] }>
    } = {
      id: 'units',
      title: 'Units',
      visible: false,
      when () {
        units.type = 'feature'
        units.geometryType = 'polygon'
        units.createQuery = () => ({})
        units.queryFeatures = () => Promise.resolve({
          features: [{
            attributes: { OBJECTID: 1, NAME: 'Lobby' },
            geometry: { rings: [[[-117.2, 34.05], [-117.19, 34.05], [-117.19, 34.06], [-117.2, 34.05]]] }
          }]
        })
        return Promise.resolve()
      }
    }
    const snapshot = await snapshotFeaturesFromMapView({
      map: {
        allLayers: {
          forEach (fn) {
            fn({
              id: 'folder',
              title: 'ArcGIS Indoors Sample Data WFL1',
              layers: { forEach () { /* unloaded group, no type yet */ } }
            })
            fn(units)
          }
        }
      }
    }, 'map-1', [
      { id: 'units', title: 'Units', enabled: true, mapType: 'indoor' }
    ])

    expect(snapshot.sources.map((source) => source.name)).toEqual(['Units'])
    expect(snapshot.sources[0].disposition).toBe('bound')
    expect(records(snapshot).map((record) => record.attributes.name)).toEqual(['Lobby'])
    expect(units.visible).toBe(true)
  })

  it('keeps a feature that is out of scale and drops a hidden one', () => {
    const snapshot = snapshotFromMapView({
      map: {
        allLayers: {
          forEach (fn) {
            fn({
              id: 'rooms',
              title: 'Rooms',
              type: 'feature',
              visible: true,
              scaleVisible: false,
              geometryType: 'polygon',
              features: [{
                attributes: { OBJECTID: 7, name: 'Hall', fill: '#7bbf75', 'fill-pattern': 'grid-pattern' },
                geometry: { rings: [[[0, 0], [1, 0], [1, 1], [0, 0]]] }
              }]
            })
            fn({
              id: 'closed',
              title: 'Closed',
              type: 'feature',
              visible: false,
              geometryType: 'point',
              features: [{ attributes: { OBJECTID: 1 }, geometry: { x: 1, y: 2 } }]
            })
          }
        }
      }
    }, 'map-1')

    expect(records(snapshot)).toHaveLength(1)
    expect(snapshot.unavailable).toEqual([])
    expect(records(snapshot)[0].key.recordId).toBe('7')
    expect(records(snapshot)[0].geometry?.type).toBe('Polygon')
    expect(records(snapshot)[0].attributes['fill-pattern']).toBe('grid-pattern')
    expect(snapshot.sources.find((source) => source.id === 'closed')?.disposition).toBe('visualOnly')
  })

  it('lists a visible feature that has no Audiom rule colors', () => {
    const snapshot = snapshotFromMapView({
      map: {
        allLayers: {
          forEach (fn) {
            fn({
              id: 'places',
              title: 'Places',
              type: 'feature',
              visible: true,
              geometryType: 'point',
              displayField: 'TITLE',
              features: [{
                attributes: { OBJECTID: 3, TITLE: 'Library' },
                geometry: { longitude: -71.06, latitude: 42.36 }
              }]
            })
          }
        }
      }
    }, 'map-1')

    expect(snapshot.sources[0].disposition).toBe('bound')
    expect(records(snapshot)).toHaveLength(1)
    expect(snapshot.unavailable).toEqual([])
    expect(records(snapshot)[0].attributes.name).toBe('Library')
    expect(records(snapshot)[0].attributes.fill).toBeUndefined()
  })

  it('keeps the category Audiom uses to find a step sound', () => {
    const snapshot = snapshotFromMapView({
      map: {
        allLayers: {
          forEach (fn) {
            fn({
              id: 'places',
              title: 'Places',
              type: 'feature',
              visible: true,
              geometryType: 'point',
              features: [{
                attributes: {
                  OBJECTID: 3,
                  name: 'Boston Common',
                  ruleType: 'park',
                  ruleName: 'Park',
                  soundPriority: 2
                },
                geometry: { longitude: -71.06, latitude: 42.36 }
              }]
            })
          }
        }
      }
    }, 'map-1')

    expect(records(snapshot)[0].attributes.name).toBe('Boston Common')
    expect(records(snapshot)[0].attributes.ruleType).toBe('park')
    expect(records(snapshot)[0].attributes.ruleName).toBe('Park')
    expect(records(snapshot)[0].attributes.soundPriority).toBe(2)
  })

  it('uses a plain layer type column when Audiom has no category', () => {
    const snapshot = snapshotFromMapView({
      map: {
        allLayers: {
          forEach (fn) {
            fn({
              id: 'places',
              title: 'Places',
              type: 'feature',
              visible: true,
              geometryType: 'point',
              displayField: 'NAME',
              features: [{
                attributes: { OBJECTID: 3, NAME: 'Boston Common', TYPE: 'park' },
                geometry: { longitude: -71.06, latitude: 42.36 }
              }]
            })
          }
        }
      }
    }, 'map-1')

    expect(records(snapshot)[0].attributes.name).toBe('Boston Common')
    expect(records(snapshot)[0].attributes.ruleType).toBe('park')
  })

  it('stores the tooltip title when the name is not in a column called name', () => {
    const snapshot = snapshotFromMapView({
      map: {
        allLayers: {
          forEach (fn) {
            fn({
              id: 'parcels',
              title: 'percentImpervious_allMP_compare_raip',
              type: 'feature',
              visible: true,
              geometryType: 'polygon',
              objectIdField: 'OBJECTID',
              popupTemplate: { title: '{OWNER}' },
              features: [{
                attributes: { OBJECTID: 7, OWNER: 'CITY OF MANASSAS PARK', percentImpervious: 42 },
                geometry: { rings: [[[-77.48, 38.85], [-77.47, 38.85], [-77.47, 38.86], [-77.48, 38.85]]] }
              }]
            })
          }
        }
      }
    }, 'map-1')

    expect(records(snapshot)).toHaveLength(1)
    expect(records(snapshot)[0].attributes.name).toBe('CITY OF MANASSAS PARK')
  })

  it('does not speak the floor catalog as Levels: Level 1', () => {
    const snapshot = snapshotFromMapView({
      map: {
        allLayers: {
          forEach (fn) {
            fn({
              id: 'levels',
              title: 'Levels',
              type: 'feature',
              visible: true,
              geometryType: 'polygon',
              floorCatalog: true,
              popupTemplate: { title: 'Levels: {NAME}' },
              features: [{
                attributes: { OBJECTID: 1, NAME: 'Level 1' },
                geometry: { rings: [[[-117.2, 34.05], [-117.19, 34.05], [-117.19, 34.06], [-117.2, 34.05]]] }
              }]
            })
          }
        }
      }
    }, 'map-1')

    expect(records(snapshot)[0].attributes.name).toBe('Level 1')
    expect(records(snapshot)[0].attributes.ruleType).toBe('level')
    expect(records(snapshot)[0].attributes.name).not.toContain('Levels:')
  })

  it('waits for a layer to load before querying its features', async () => {
    let ready = false
    const snapshot = await snapshotFeaturesFromMapView({
      map: {
        allLayers: {
          forEach (fn) {
            fn({
              id: 'places',
              title: 'Places',
              type: 'feature',
              visible: true,
              geometryType: 'point',
              displayField: 'TITLE',
              when () {
                ready = true
                return Promise.resolve()
              },
              createQuery () {
                return {}
              },
              queryFeatures () {
                if (!ready) return Promise.resolve({ features: [] })
                return Promise.resolve({
                  features: [{
                    attributes: { OBJECTID: 3, TITLE: 'Library' },
                    geometry: { longitude: -71.06, latitude: 42.36 }
                  }]
                })
              }
            })
            fn({
              id: 'group',
              title: 'Group',
              type: 'group',
              visible: true,
              layers: {
                forEach (child) {
                  child({
                    id: 'nested',
                    title: 'Nested',
                    type: 'feature',
                    visible: true,
                    geometryType: 'point',
                    createQuery () { return {} },
                    queryFeatures () {
                      return Promise.resolve({
                        features: [{
                          attributes: { OBJECTID: 9, name: 'Cafe' },
                          geometry: { x: 1, y: 2 }
                        }]
                      })
                    }
                  })
                }
              }
            })
          }
        }
      }
    }, 'map-1')

    expect(records(snapshot).map((record) => record.attributes.name).sort()).toEqual(['Cafe', 'Library'])
  })

  it('reads Esri layer fields from the prototype and queries sublayers', async () => {
    const prototype = {
      type: 'feature',
      geometryType: 'point',
      displayField: 'TITLE',
      objectIdField: 'OBJECTID',
      createQuery () {
        return { where: '' }
      },
      queryFeatures (query: { where?: string }) {
        expect(query.where).toBe('1=1')
        return Promise.resolve({
          features: [{
            attributes: { OBJECTID: 4, TITLE: 'Museum' },
            geometry: { longitude: -71.1, latitude: 42.3 }
          }]
        })
      }
    }
    const featureLayer = Object.create(prototype) as {
      id: string
      title: string
      visible: boolean
    }
    featureLayer.id = 'places'
    featureLayer.title = 'Places'
    featureLayer.visible = true
    const sublayer = {
      id: 'parcels',
      title: 'Parcels',
      type: 'feature',
      visible: true,
      geometryType: 'point',
      createQuery () { return {} },
      queryFeatures () {
        return Promise.resolve({
          features: [{
            attributes: { OBJECTID: 8, name: 'Lot 8' },
            geometry: { x: 3, y: 4 }
          }]
        })
      }
    }
    const snapshot = await snapshotFeaturesFromMapView({
      map: {
        allLayers: {
          forEach (fn) {
            fn(featureLayer)
            fn({
              id: 'image',
              title: 'Image',
              type: 'map-image',
              visible: true,
              sublayers: { forEach (child) { child(sublayer) } }
            })
          }
        }
      }
    }, 'map-1')

    expect(records(snapshot).map((record) => record.attributes.name).sort()).toEqual(['Lot 8', 'Museum'])
  })

  it('lists the map layers and omits the avatar graphics layer', async () => {
    const snapshot = await snapshotFeaturesFromMapView({
      map: {
        allLayers: {
          forEach (fn) {
            fn({
              id: 'audiom-avatar',
              title: 'Audiom avatar',
              type: 'graphics',
              listMode: 'hide',
              visible: true
            })
            fn({
              id: 'streets',
              title: 'Streets',
              type: 'vector-tile',
              isBasemap: true,
              visible: true
            })
            fn({
              id: 'places',
              title: 'Places',
              type: 'feature',
              visible: true,
              geometryType: 'point',
              createQuery () { return {} },
              queryFeatures () {
                return Promise.resolve({ features: [] })
              }
            })
          }
        }
      }
    }, 'map-1')

    expect(snapshot.sources.map((source) => source.name)).toEqual(['Places'])
    expect(snapshot.sources[0].disposition).toBe('bound')
  })

  it('skips imagery layers that reject feature queries', async () => {
    const snapshot = await snapshotFeaturesFromMapView({
      map: {
        allLayers: {
          forEach (fn) {
            fn({
              id: 'ortho',
              title: 'Ortho 1 1 hm s va153 2025 1 sid',
              type: 'imagery',
              visible: true,
              createQuery () { return {} },
              queryFeatures () {
                return Promise.reject(new Error('query operation is not supported'))
              }
            })
            fn({
              id: 'parcels',
              title: 'Parcels',
              type: 'feature',
              visible: true,
              geometryType: 'polygon',
              displayField: 'NAME',
              createQuery () { return {} },
              queryFeatures () {
                return Promise.resolve({
                  features: [{
                    attributes: { OBJECTID: 2, NAME: 'Lot 2' },
                    geometry: { rings: [[[0, 0], [1, 0], [1, 1], [0, 0]]] }
                  }]
                })
              }
            })
          }
        }
      }
    }, 'map-1')

    expect(snapshot.sources.map((source) => source.name)).toEqual(['Parcels'])
    expect(records(snapshot).map((record) => record.attributes.name)).toEqual(['Lot 2'])
  })

  it('projects the layer spatial reference to longitude and latitude', async () => {
    setMapModuleLoader(async (modules) => {
      if (modules[0] !== 'esri/geometry/projection') return []
      return [{
        project (geometry: { rings: number[][][] }) {
          return {
            rings: geometry.rings.map((ring) => ring.map(() => [-77.449, 38.769]))
          }
        }
      }, class SpatialReference { wkid: number; constructor (properties: { wkid: number }) { this.wkid = properties.wkid } }]
    })
    const snapshot = await snapshotFeaturesFromMapView({
      map: {
        allLayers: {
          forEach (fn) {
            fn({
              id: 'impervious',
              title: 'percentImpervious_allMP_compare_naip',
              type: 'feature',
              visible: true,
              geometryType: 'polygon',
              spatialReference: { wkid: 2283 },
              createQuery () { return {} },
              queryFeatures (query: { outSpatialReference?: { wkid: number } }) {
                expect(query.outSpatialReference).toEqual({ wkid: 4326 })
                return Promise.resolve({
                  features: [{
                    attributes: { OBJECTID: 1 },
                    geometry: {
                      rings: [[
                        [286790.3261000002, 4294282.0997],
                        [286800, 4294282.0997],
                        [286800, 4294290],
                        [286790.3261000002, 4294282.0997]
                      ]]
                    }
                  }]
                })
              }
            })
          }
        }
      }
    }, 'map-1')

    const coordinates = records(snapshot)[0].geometry?.coordinates as number[][][]
    expect(coordinates[0][0]).toEqual([-77.449, 38.769])
    setMapModuleLoader(null)
  })

  it('converts Web Mercator meters when the projection engine is missing', async () => {
    setMapModuleLoader(async () => {
      throw new Error('projection engine missing')
    })
    const snapshot = await snapshotFeaturesFromMapView({
      map: {
        allLayers: {
          forEach (fn) {
            fn({
              id: 'parcels',
              title: 'Parcels',
              type: 'feature',
              visible: true,
              geometryType: 'polygon',
              spatialReference: { wkid: 3857 },
              createQuery () { return {} },
              queryFeatures () {
                return Promise.resolve({
                  features: [{
                    attributes: { OBJECTID: 1, NAME: 'Lot 1' },
                    geometry: {
                      rings: [[
                        [-8610000, 4680000],
                        [-8609000, 4680000],
                        [-8609000, 4681000],
                        [-8610000, 4680000]
                      ]]
                    }
                  }]
                })
              }
            })
          }
        }
      }
    }, 'map-1')

    const coordinates = records(snapshot)[0].geometry?.coordinates as number[][][]
    expect(coordinates[0][0][0]).toBeCloseTo(-77.345, 2)
    expect(coordinates[0][0][1]).toBeCloseTo(38.708, 2)
    setMapModuleLoader(null)
  })

  it('queries the tracts in the current view, not the first page of the service', async () => {
    const extent = { xmin: -77.48, ymin: 38.74, xmax: -77.46, ymax: 38.76 }
    const snapshot = await snapshotFeaturesFromMapView({
      view: { extent },
      map: {
        allLayers: {
          forEach (fn) {
            fn({
              id: 'parcels',
              title: 'Parcels',
              type: 'feature',
              visible: true,
              geometryType: 'polygon',
              createQuery () { return {} },
              queryFeatures (query: { geometry?: unknown, spatialRelationship?: string }) {
                expect(query.geometry).toBe(extent)
                expect(query.spatialRelationship).toBe('intersects')
                return Promise.resolve({
                  features: [{
                    attributes: { OBJECTID: 9, NAME: 'Parcel 9' },
                    geometry: { rings: [[[-77.471, 38.749], [-77.469, 38.749], [-77.469, 38.751], [-77.471, 38.749]]] }
                  }]
                })
              }
            })
          }
        }
      }
    }, 'map-1')

    expect(records(snapshot).map((record) => record.attributes.name)).toEqual(['Parcel 9'])
  })

  it('includes the tract under the indicator when it is not in the view page', async () => {
    const snapshot = await snapshotFeaturesFromMapView({
      map: {
        allLayers: {
          forEach (fn) {
            fn({
              id: 'parcels',
              title: 'Parcels',
              type: 'feature',
              visible: true,
              geometryType: 'polygon',
              objectIdField: 'OBJECTID',
              createQuery () { return {} },
              queryFeatures (query: { geometry?: { type?: string, x?: number } }) {
                if (query.geometry?.type === 'point') {
                  expect(query.geometry.x).toBe(-77.47)
                  return Promise.resolve({
                    features: [{
                      attributes: { OBJECTID: 9, NAME: 'Parcel 9' },
                      geometry: { rings: [[[-77.471, 38.749], [-77.469, 38.749], [-77.469, 38.751], [-77.471, 38.749]]] }
                    }]
                  })
                }
                return Promise.resolve({
                  features: [{
                    attributes: { OBJECTID: 1, NAME: 'Parcel 1' },
                    geometry: { rings: [[[-77.2, 38.5], [-77.1, 38.5], [-77.1, 38.6], [-77.2, 38.5]]] }
                  }]
                })
              }
            })
          }
        }
      }
    }, 'map-1', undefined, undefined, { longitude: -77.47, latitude: 38.75 })

    expect(records(snapshot).map((record) => record.attributes.name)).toEqual(['Parcel 1', 'Parcel 9'])
  })

  it('keeps every part of a multipart polygon so each piece can be entered', async () => {
    const snapshot = await snapshotFeaturesFromMapView({
      map: {
        allLayers: {
          forEach (fn) {
            fn({
              id: 'tracts',
              title: 'Tracts',
              type: 'feature',
              visible: true,
              geometryType: 'polygon',
              objectIdField: 'OBJECTID',
              createQuery () { return {} },
              queryFeatures () {
                return Promise.resolve({
                  features: [{
                    attributes: { OBJECTID: 5, NAME: 'Tract 5' },
                    geometry: {
                      rings: [
                        [[-77.5, 38.7], [-77.5, 38.8], [-77.4, 38.8], [-77.4, 38.7], [-77.5, 38.7]],
                        [[-77.2, 38.7], [-77.2, 38.8], [-77.1, 38.8], [-77.1, 38.7], [-77.2, 38.7]]
                      ]
                    }
                  }]
                })
              }
            })
          }
        }
      }
    }, 'map-1')

    const geometry = records(snapshot)[0].geometry
    expect(geometry?.type).toBe('MultiPolygon')
    expect((geometry?.coordinates as number[][][][]).length).toBe(2)
  })

  it('copies field aliases as plain objects after the layer loads', async () => {
    const snapshot = await snapshotFeaturesFromMapView({
      map: {
        allLayers: {
          forEach (fn) {
            fn({
              id: 'impervious',
              title: 'Parcels',
              type: 'feature',
              visible: true,
              geometryType: 'polygon',
              fields: [{ name: 'OBJECTID', alias: 'OBJECTID', type: 'oid' }],
              when () {
                this.fields = [{
                  name: 'total_percent',
                  alias: 'Percent Impervious (percent)',
                  type: 'double'
                }]
                return Promise.resolve()
              },
              createQuery () { return {} },
              queryFeatures () {
                return Promise.resolve({ features: [] })
              }
            })
          }
        }
      }
    }, 'map-1')

    const queried = (snapshot as { queriedLayers?: Array<{ fields?: Array<{ name?: string, alias?: string }> }> }).queriedLayers
    expect(queried?.[0].fields).toEqual([{
      name: 'total_percent',
      alias: 'Percent Impervious (percent)',
      type: 'double'
    }])
  })

  it('excludes a basemap base layer that rides in allLayers', async () => {
    let loaded = false
    const hillshade = {
      id: 'hillshade',
      title: 'World_Hillshade',
      type: 'feature',
      visible: true,
      when () {
        loaded = true
        return Promise.resolve()
      },
      createQuery () { return {} },
      queryFeatures () { return Promise.resolve({ features: [] }) }
    }
    const places = {
      id: 'places',
      title: 'Places',
      type: 'feature',
      visible: true,
      geometryType: 'point',
      createQuery () { return {} },
      queryFeatures () {
        return Promise.resolve({
          features: [{
            attributes: { OBJECTID: 1, name: 'Library' },
            geometry: { longitude: -71.06, latitude: 42.36 }
          }]
        })
      }
    }
    const snapshot = await snapshotFeaturesFromMapView({
      map: {
        allLayers: { forEach (fn) { fn(hillshade); fn(places) } },
        basemap: { baseLayers: { forEach (fn) { fn(hillshade) } } }
      }
    }, 'map-1')

    expect(loaded).toBe(false)
    expect(snapshot.sources.map((source) => source.name)).toEqual(['Places'])
    expect(records(snapshot).map((record) => record.attributes.name)).toEqual(['Library'])
  })

  it('skips a layer whose load never resolves without failing the snapshot', async () => {
    jest.useFakeTimers()
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    const error = jest.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const pending = snapshotFeaturesFromMapView({
        map: {
          allLayers: {
            forEach (fn) {
              fn({
                id: 'hillshade',
                title: 'World_Hillshade',
                type: 'feature',
                visible: true,
                geometryType: 'point',
                when () { return new Promise<void>(() => {}) },
                createQuery () { return {} },
                queryFeatures () { return Promise.resolve({ features: [] }) }
              })
              fn({
                id: 'places',
                title: 'Places',
                type: 'feature',
                visible: true,
                geometryType: 'point',
                createQuery () { return {} },
                queryFeatures () {
                  return Promise.resolve({
                    features: [{
                      attributes: { OBJECTID: 1, name: 'Library' },
                      geometry: { longitude: -71.06, latitude: 42.36 }
                    }]
                  })
                }
              })
            }
          }
        }
      }, 'map-1')
      await jest.advanceTimersByTimeAsync(8000)
      const snapshot = await pending

      expect(snapshot.sources.map((source) => source.name).sort()).toEqual(['Places'])
      expect(records(snapshot).map((record) => record.attributes.name)).toEqual(['Library'])
      expect(warn).toHaveBeenCalledWith('Audiom skipped a layer that did not finish loading', 'World_Hillshade')
      expect(error).not.toHaveBeenCalledWith('Audiom could not load layer', 'World_Hillshade', expect.anything())
    } finally {
      warn.mockRestore()
      error.mockRestore()
      jest.useRealTimers()
    }
  })

  it('drops a layer that reveals a raster type only after it loads', async () => {
    let queried = false
    const snapshot = await snapshotFeaturesFromMapView({
      map: {
        allLayers: {
          forEach (fn) {
            fn({
              id: 'hillshade',
              title: 'World_Hillshade',
              type: '',
              visible: true,
              when () {
                this.type = 'tile'
                return Promise.resolve()
              },
              createQuery () { return {} },
              queryFeatures () {
                queried = true
                return Promise.resolve({ features: [] })
              }
            })
            fn({
              id: 'places',
              title: 'Places',
              type: 'feature',
              visible: true,
              geometryType: 'point',
              createQuery () { return {} },
              queryFeatures () {
                return Promise.resolve({
                  features: [{
                    attributes: { OBJECTID: 1, name: 'Library' },
                    geometry: { longitude: -71.06, latitude: 42.36 }
                  }]
                })
              }
            })
          }
        }
      }
    }, 'map-1')

    expect(queried).toBe(false)
    expect(records(snapshot).map((record) => record.attributes.name)).toEqual(['Library'])
  })

  it('joins indoor LEVEL_ID to the Levels layer and pages past the first room', async () => {
    const ring = [[[-117.195, 34.056], [-117.194, 34.056], [-117.194, 34.057], [-117.195, 34.056]]]
    const levelId = '{BAE9BBC5-D74F-4B7A-9904-9763AE70CCF2}'
    let unitStarts: number[] = []
    const levels = {
      id: 'levels',
      title: 'Levels',
      type: 'feature',
      visible: true,
      geometryType: 'polygon',
      fields: [
        { name: 'LEVEL_ID', type: 'esriFieldTypeString' },
        { name: 'NAME', type: 'esriFieldTypeString' },
        { name: 'VERTICAL_ORDER', type: 'esriFieldTypeInteger' }
      ],
      definitionExpression: `LEVEL_ID = '${levelId}'`,
      createQuery () { return {} },
      queryFeatures () {
        return Promise.resolve({
          features: [{
            attributes: { OBJECTID: 1, LEVEL_ID: levelId, NAME: 'Level 1', VERTICAL_ORDER: 0 },
            geometry: { rings: ring }
          }]
        })
      }
    }
    const units = {
      id: 'units',
      title: 'Units',
      type: 'feature',
      visible: true,
      geometryType: 'polygon',
      fields: [
        { name: 'LEVEL_ID', type: 'esriFieldTypeString' },
        { name: 'NAME', type: 'esriFieldTypeString' },
        { name: 'USE_TYPE', type: 'esriFieldTypeString' }
      ],
      createQuery () { return { where: "LEVEL_ID = '{OLD}'" } },
      queryFeatures (query: { start?: number, where?: string }) {
        // The view floor filter must not page only the current floor.
        expect(query.where).toBe('1=1')
        unitStarts.push(query.start || 0)
        if (!query.start) {
          return Promise.resolve({
            exceededTransferLimit: true,
            features: [{
              attributes: { OBJECTID: 1, NAME: 'Office 201', LEVEL_ID: levelId, USE_TYPE: 'Office' },
              geometry: { rings: ring }
            }]
          })
        }
        return Promise.resolve({
          features: [{
            attributes: { OBJECTID: 2, NAME: 'Restroom', LEVEL_ID: levelId, USE_TYPE: 'Restroom' },
            geometry: { rings: [[[-117.193, 34.056], [-117.192, 34.056], [-117.192, 34.057], [-117.193, 34.056]]] }
          }]
        })
      }
    }
    const snapshot = await snapshotFeaturesFromMapView({
      map: { allLayers: { forEach (fn) { fn(levels); fn(units) } } }
    }, 'map-1')

    expect(unitStarts).toEqual([0, 1])
    const restroom = records(snapshot).find((record) => record.attributes.name === 'Restroom')
    const office = records(snapshot).find((record) => record.attributes.name === 'Office 201')
    expect(restroom?.attributes.levelOrdinal).toBe(0)
    expect(restroom?.attributes.levelName).toBe('Level 1')
    expect(office?.attributes.levelName).toBe('Level 1')
  })

  it('queries every floor after the embed clears the published floor clause', async () => {
    const ring = [[[-117.195, 34.056], [-117.194, 34.056], [-117.194, 34.057], [-117.195, 34.056]]]
    const floors = [
      { id: '{LEVEL-1}', name: 'Level 1', order: 0 },
      { id: '{LEVEL-2}', name: 'Level 2', order: 1 },
      { id: '{LEVEL-3}', name: 'Level 3', order: 2 }
    ]
    const fields = (names: string[]) => ({
      length: names.length,
      forEach (fn: (field: { name: string }) => void) {
        names.forEach((name) => fn({ name }))
      }
    })
    const levelFeatures = floors.map((floor, index) => ({
      attributes: { OBJECTID: index + 1, LEVEL_ID: floor.id, NAME: floor.name, VERTICAL_ORDER: floor.order },
      geometry: { rings: ring }
    }))
    const unitFeatures = floors.map((floor, index) => ({
      attributes: { OBJECTID: index + 1, NAME: `Room ${index}`, LEVEL_ID: floor.id },
      geometry: { rings: ring }
    }))
    const levels = {
      id: 'levels',
      title: 'Levels',
      type: 'feature',
      visible: true,
      geometryType: 'polygon',
      objectIdField: 'OBJECTID',
      fields: fields(['LEVEL_ID', 'NAME', 'VERTICAL_ORDER', 'OBJECTID']),
      definitionExpression: `LEVEL_ID = '${floors[0].id}'`,
      when () {
        this.definitionExpression = null
        return Promise.resolve()
      },
      createQuery () { return { where: this.definitionExpression || undefined } },
      queryFeatures (query: { where?: string, outStatistics?: unknown }) {
        if (!query.outStatistics) expect(query.where).toBe('1=1')
        return Promise.resolve({ features: query.outStatistics ? [] : levelFeatures })
      }
    }
    const units = {
      id: 'units',
      title: 'Units',
      type: 'feature',
      visible: true,
      geometryType: 'polygon',
      objectIdField: 'OBJECTID',
      fields: fields(['LEVEL_ID', 'NAME', 'OBJECTID']),
      definitionExpression: `LEVEL_ID = '${floors[0].id}'`,
      when () {
        this.definitionExpression = null
        return Promise.resolve()
      },
      createQuery () { return {} },
      queryFeatures (query: { where?: string, outStatistics?: unknown }) {
        if (!query.outStatistics) expect(query.where).toBe('1=1')
        return Promise.resolve({ features: query.outStatistics ? [] : unitFeatures })
      }
    }
    const snapshot = await snapshotFeaturesFromMapView({
      map: { allLayers: { forEach (fn) { fn(levels); fn(units) } } }
    }, 'map-1', [
      { id: 'levels', title: 'Levels', enabled: true, mapType: 'indoor' },
      { id: 'units', title: 'Units', enabled: true, mapType: 'indoor' }
    ])

    expect([...new Set(records(snapshot).map((record) => record.attributes.levelOrdinal))].sort()).toEqual([0, 1, 2])
  })

  it('stamps floors when the floor clause was already cleared', async () => {
    const ring = [[[-117.195, 34.056], [-117.194, 34.056], [-117.194, 34.057], [-117.195, 34.056]]]
    const floors = [
      { id: '{LEVEL-1}', name: 'Level 1', order: 0 },
      { id: '{LEVEL-2}', name: 'Level 2', order: 1 }
    ]
    const levels = {
      id: 'levels',
      title: 'Levels',
      type: 'feature',
      visible: true,
      geometryType: 'polygon',
      objectIdField: 'OBJECTID',
      fields: [
        { name: 'LEVEL_ID' },
        { name: 'NAME' },
        { name: 'VERTICAL_ORDER' },
        { name: 'OBJECTID' }
      ],
      definitionExpression: null,
      createQuery () { return {} },
      queryFeatures (query: { outStatistics?: unknown }) {
        if (query.outStatistics) return Promise.resolve({ features: [] })
        return Promise.resolve({
          features: floors.map((floor, index) => ({
            attributes: { OBJECTID: index + 1, LEVEL_ID: floor.id, NAME: floor.name, VERTICAL_ORDER: floor.order },
            geometry: { rings: ring }
          }))
        })
      }
    }
    const units = {
      id: 'units',
      title: 'Units',
      type: 'feature',
      visible: true,
      geometryType: 'polygon',
      objectIdField: 'OBJECTID',
      fields: [{ name: 'LEVEL_ID' }, { name: 'NAME' }, { name: 'OBJECTID' }],
      definitionExpression: null,
      createQuery () { return {} },
      queryFeatures (query: { outStatistics?: unknown }) {
        if (query.outStatistics) return Promise.resolve({ features: [] })
        return Promise.resolve({
          features: floors.flatMap((floor, floorIndex) => [0, 1].map((room) => ({
            attributes: {
              OBJECTID: floorIndex * 2 + room + 1,
              NAME: `Room ${floorIndex}-${room}`,
              LEVEL_ID: floor.id
            },
            geometry: { rings: ring }
          })))
        })
      }
    }
    const snapshot = await snapshotFeaturesFromMapView({
      map: { allLayers: { forEach (fn) { fn(levels); fn(units) } } }
    }, 'map-1', [
      { id: 'levels', title: 'Levels', enabled: true, mapType: 'indoor' },
      { id: 'units', title: 'Units', enabled: true, mapType: 'indoor' }
    ])

    const levelRows = records(snapshot).filter((record) => record.sourceId === 'levels')
    expect(levelRows.map((record) => record.attributes.levelOrdinal).sort()).toEqual([0, 1])
    expect(records(snapshot).find((record) => record.attributes.name === 'Room 0-0')?.attributes.levelName).toBe('Level 1')
  })

  it('counts every unit when the floor clause matches nothing and rings are meters', async () => {
    setMapModuleLoader(async () => {
      throw new Error('projection unavailable')
    })
    const ring = [[[-13046083.87, 4036397.97], [-13046029.17, 4036397.97], [-13046029.17, 4036434.96], [-13046083.87, 4036397.97]]]
    const units = {
      id: 'units',
      title: 'Units',
      type: 'feature',
      visible: true,
      geometryType: 'polygon',
      objectIdField: 'OBJECTID',
      spatialReference: { wkid: 102100 },
      fields: [{ name: 'LEVEL_ID' }, { name: 'NAME' }, { name: 'OBJECTID' }],
      definitionExpression: "LEVEL_ID = '{missing}'",
      createQuery () {
        return { where: this.definitionExpression || undefined }
      },
      queryFeatureCount () {
        return Promise.resolve(239)
      },
      queryFeatures (query: { where?: string, outStatistics?: unknown }) {
        if (query.outStatistics) return Promise.resolve({ features: [] })
        expect(query.where).toBe('1=1')
        expect(this.definitionExpression).toBeNull()
        return Promise.resolve({
          features: [{
            attributes: { OBJECTID: 1, NAME: 'Office', LEVEL_ID: '{LEVEL-1}' },
            geometry: { rings: ring }
          }]
        })
      }
    }
    try {
      const snapshot = await snapshotFeaturesFromMapView({
        map: { allLayers: { forEach (fn) { fn(units) } } }
      }, 'map-1', [
        { id: 'units', title: 'Units', enabled: true, mapType: 'indoor' }
      ])
      expect(snapshot.sources.find((source) => source.id === 'units')?.recordCount).toBe(239)
      expect(records(snapshot)).toHaveLength(1)
      const office = records(snapshot)[0]
      expect(office.attributes.name).toBe('Office')
      expect(Math.abs((office.geometry?.coordinates as number[][][])[0][0][0] + 117)).toBeLessThan(1)
    } finally {
      setMapModuleLoader(null)
    }
  })

  it('pages Hawaii tracts whole even though the state is wider than a county', async () => {
    const where = "State = 'Hawaii'"
    let geometry: unknown = 'unset'
    const tracts = {
      id: 'tracts',
      title: 'Tract',
      type: 'feature',
      visible: true,
      geometryType: 'polygon',
      objectIdField: 'OBJECTID',
      displayField: 'NAME',
      fields: [{ name: 'OBJECTID' }, { name: 'NAME' }, { name: 'B03002_001E' }],
      definitionExpression: where,
      fullExtent: {
        xmin: -19851966,
        ymin: 2144424,
        xmax: -17232996,
        ymax: 3299775,
        spatialReference: { wkid: 102100 }
      },
      createQuery () {
        return { where: this.definitionExpression || undefined }
      },
      queryFeatureCount () {
        return Promise.resolve(436)
      },
      queryFeatures (query: { geometry?: unknown, outStatistics?: unknown }) {
        if (query.outStatistics) return Promise.resolve({ features: [] })
        geometry = query.geometry
        return Promise.resolve({
          features: [{
            attributes: { OBJECTID: 1, NAME: 'Census Tract 201', B03002_001E: 1200 },
            geometry: { rings: [[[-159.47, 22.12], [-159.46, 22.12], [-159.46, 22.13], [-159.47, 22.12]]] }
          }]
        })
      }
    }
    const snapshot = await snapshotFeaturesFromMapView({
      view: { extent: { xmin: -160, ymin: 21.5, xmax: -159, ymax: 22.5 } },
      map: { allLayers: { forEach (fn) { fn(tracts) } } }
    }, 'map-1', [
      { id: 'tracts', title: 'Tract', enabled: true, mapType: 'heatmap' }
    ], undefined, { longitude: -159.55, latitude: 22.07 })
    expect(geometry).toBeNull()
    expect(snapshot.coverage).toBe('layer')
    expect(records(snapshot).map((record) => record.attributes.name)).toEqual(['Census Tract 201'])
    expect(snapshot.sources.find((source) => source.id === 'tracts')?.recordCount).toBe(436)
  })

  it('fences a whole Hawaii load past the Kauai camera, including tracts 211.01 and 212.03', async () => {
    // A view-constrained extent query. The outer tracts are not in this box.
    const camera: [number, number, number, number] = [-159.82022327720844, 21.90405762342492, -159.29116291343965, 22.232090591732728]
    // Eastern shore of Hawaiʻi island, and the south tract beside it.
    const tract211 = { west: -154.96634252159524, south: 19.357729475151988, east: -154.80663652066664, north: 19.51822946510213 }
    const tract212 = { west: -155.83899950742716, south: 19.05523250236207, east: -155.01636952100313, north: 19.54759247800853 }
    const ring = (box: { west: number, south: number, east: number, north: number }) => [[
      [box.west, box.south], [box.east, box.south], [box.east, box.north], [box.west, box.north], [box.west, box.south]
    ]]
    const tracts = {
      id: 'tracts',
      title: 'Tract',
      type: 'feature',
      visible: true,
      geometryType: 'polygon',
      objectIdField: 'OBJECTID',
      fields: [{ name: 'OBJECTID' }, { name: 'NAME' }],
      definitionExpression: "State = 'Hawaii'",
      fullExtent: {
        xmin: -19851966,
        ymin: 2144424,
        xmax: -17232996,
        ymax: 3299775,
        spatialReference: { wkid: 102100 }
      },
      createQuery () {
        return { where: this.definitionExpression, geometry: { xmin: camera[0], ymin: camera[1], xmax: camera[2], ymax: camera[3] } }
      },
      queryExtent (query: { geometry?: unknown, outSpatialReference?: { wkid?: number } }) {
        expect(query.geometry).toBeNull()
        expect(query.outSpatialReference).toEqual({ wkid: 4326 })
        return Promise.resolve({
          xmin: camera[0],
          ymin: camera[1],
          xmax: camera[2],
          ymax: camera[3],
          spatialReference: { wkid: 4326 }
        })
      },
      queryFeatureCount () {
        return Promise.resolve(436)
      },
      queryFeatures () {
        return Promise.resolve({
          features: [
            { attributes: { OBJECTID: 1, NAME: 'Census Tract 211.01' }, geometry: { rings: ring(tract211) } },
            { attributes: { OBJECTID: 2, NAME: 'Census Tract 212.03' }, geometry: { rings: ring(tract212) } }
          ]
        })
      }
    }
    const snapshot = await snapshotFeaturesFromMapView({
      view: { extent: { xmin: camera[0], ymin: camera[1], xmax: camera[2], ymax: camera[3] } },
      map: { allLayers: { forEach (fn) { fn(tracts) } } }
    }, 'map-1', [
      { id: 'tracts', title: 'Tract', enabled: true, mapType: 'heatmap' }
    ], undefined, { longitude: -159.55569309532407, latitude: 22.068074107578816 })
    expect(snapshot.coverage).toBe('layer')
    const fence = navigationFence(snapshot.coverage, snapshot.loadedExtent, camera)
    expect(fence).toBeDefined()
    expect(fence?.[0]).toBeLessThan(tract212.west)
    expect(fence?.[1]).toBeLessThan(tract212.south)
    expect(fence?.[2]).toBeGreaterThan(tract211.east)
    expect(fence?.[3]).toBeGreaterThan(Math.max(tract211.north, tract212.north))
    expect(fence).not.toEqual(camera)
  })

  it('keeps a census State filter instead of reloading national tract tiles', async () => {
    const where = "State = 'Hawaii'"
    const counted: string[] = []
    const tracts = {
      id: 'tracts',
      title: 'Tract',
      type: 'feature',
      visible: true,
      geometryType: 'polygon',
      objectIdField: 'OBJECTID',
      fields: [{ name: 'State' }, { name: 'OBJECTID' }, { name: 'B03002_001E' }],
      definitionExpression: where,
      createQuery () {
        return { where: this.definitionExpression || undefined }
      },
      queryFeatureCount (query: { where?: string }) {
        counted.push(query.where || '')
        return Promise.resolve(351)
      },
      queryFeatures (query: { where?: string, outStatistics?: unknown }) {
        expect(query.where).toBe(where)
        expect(this.definitionExpression).toBe(where)
        if (query.outStatistics) return Promise.resolve({ features: [] })
        return Promise.resolve({
          features: [{
            attributes: { OBJECTID: 1, State: 'Hawaii', name: 'Tract 1', B03002_001E: 1200 },
            geometry: { rings: [[[-157.9, 21.3], [-157.8, 21.3], [-157.8, 21.4], [-157.9, 21.3]]] }
          }]
        })
      }
    }
    const snapshot = await snapshotFeaturesFromMapView({
      map: { allLayers: { forEach (fn) { fn(tracts) } } }
    }, 'map-1', [
      { id: 'tracts', title: 'Tract', enabled: true, mapType: 'heatmap' }
    ])
    expect(tracts.definitionExpression).toBe(where)
    expect(counted).toEqual([where])
    expect(records(snapshot)[0]?.attributes.name).toBe('Tract 1')
  })

  it('pages a filtered heatmap past the service page so later tracts are not empty', async () => {
    const where = "State = 'Hawaii'"
    const starts: Array<number | undefined> = []
    const ring = (offset: number) => [[[-157.9 + offset, 21.3], [-157.8 + offset, 21.3], [-157.8 + offset, 21.4], [-157.9 + offset, 21.3]]]
    const tracts = {
      id: 'tracts',
      title: 'Tract',
      type: 'feature',
      visible: true,
      geometryType: 'polygon',
      objectIdField: 'OBJECTID',
      fields: [{ name: 'State' }, { name: 'OBJECTID' }, { name: 'NAME' }],
      definitionExpression: where,
      createQuery () {
        return { where: this.definitionExpression || undefined }
      },
      queryFeatureCount () {
        return Promise.resolve(2)
      },
      queryFeatures (query: { start?: number, geometry?: unknown, outStatistics?: unknown }) {
        if (query.outStatistics) return Promise.resolve({ features: [] })
        starts.push(query.start)
        expect(query.geometry).toBeNull()
        if (!query.start) {
          return Promise.resolve({
            exceededTransferLimit: true,
            features: [{
              attributes: { OBJECTID: 1, State: 'Hawaii', NAME: 'Tract 1' },
              geometry: { rings: ring(0) }
            }]
          })
        }
        return Promise.resolve({
          features: [{
            attributes: { OBJECTID: 2, State: 'Hawaii', NAME: 'Tract 2' },
            geometry: { rings: ring(0.2) }
          }]
        })
      }
    }
    const snapshot = await snapshotFeaturesFromMapView({
      view: { extent: { xmin: -158, ymin: 21, xmax: -157, ymax: 22 } },
      map: { allLayers: { forEach (fn) { fn(tracts) } } }
    }, 'map-1', [
      { id: 'tracts', title: 'Tract', enabled: true, mapType: 'heatmap' }
    ])
    expect(starts).toEqual([0, 1])
    expect(records(snapshot).map((record) => record.attributes.name)).toEqual(['Tract 1', 'Tract 2'])
  })

  it('pages a city parcel heatmap whole so a later plot is not Empty Space', async () => {
    const starts: Array<number | undefined> = []
    let geometry: unknown = 'unset'
    const ring = [[[-77.45, 38.77], [-77.44, 38.77], [-77.44, 38.78], [-77.45, 38.77]]]
    const parcels = {
      id: 'impervious',
      title: 'percentImpervious_allMP_compare_naip',
      type: 'feature',
      visible: true,
      geometryType: 'polygon',
      objectIdField: 'OBJECTID',
      displayField: 'owners_name_1',
      fields: [{ name: 'OBJECTID' }, { name: 'owners_name_1' }],
      createQuery () { return {} },
      queryFeatureCount () { return Promise.resolve(5031) },
      queryFeatures (query: { start?: number, geometry?: unknown, outStatistics?: unknown }) {
        if (query.outStatistics) return Promise.resolve({ features: [] })
        starts.push(query.start)
        geometry = query.geometry
        if (!query.start) {
          return Promise.resolve({
            exceededTransferLimit: true,
            features: [{
              attributes: { OBJECTID: 1, owners_name_1: 'FIRST OWNER' },
              geometry: { rings: ring }
            }]
          })
        }
        return Promise.resolve({
          features: [{
            attributes: { OBJECTID: 4000, owners_name_1: 'CITY OF MANASSAS PARK' },
            geometry: { rings: ring }
          }]
        })
      }
    }
    const snapshot = await snapshotFeaturesFromMapView({
      view: { extent: { xmin: -77.48, ymin: 38.74, xmax: -77.42, ymax: 38.8 } },
      map: { allLayers: { forEach (fn) { fn(parcels) } } }
    }, 'map-1', [
      { id: 'impervious', title: 'percentImpervious_allMP_compare_naip', enabled: true, mapType: 'heatmap' }
    ])

    expect(geometry).toBeNull()
    expect(starts).toEqual([0, 1])
    expect(records(snapshot).map((record) => record.attributes.name)).toEqual([
      'FIRST OWNER',
      'CITY OF MANASSAS PARK'
    ])
  })

  it('pages a neighborhood, not the camera, when the heatmap is larger than one city', async () => {
    const extent = { xmin: -77.48, ymin: 38.74, xmax: -77.42, ymax: 38.8 }
    const starts: Array<number | undefined> = []
    let geometry: { xmin?: number, xmax?: number, ymin?: number, ymax?: number } | undefined
    const ring = [[[-77.45, 38.77], [-77.44, 38.77], [-77.44, 38.78], [-77.45, 38.77]]]
    const parcels = {
      id: 'parcels',
      title: 'Parcels',
      type: 'feature',
      visible: true,
      geometryType: 'polygon',
      objectIdField: 'OBJECTID',
      displayField: 'owners_name_1',
      fields: [{ name: 'OBJECTID' }, { name: 'owners_name_1' }],
      createQuery () { return {} },
      queryFeatureCount () { return Promise.resolve(100000) },
      queryFeatures (query: { start?: number, geometry?: { xmin?: number, xmax?: number, ymin?: number, ymax?: number }, outStatistics?: unknown }) {
        if (query.outStatistics) return Promise.resolve({ features: [] })
        geometry = query.geometry
        starts.push(query.start)
        if (!query.start) {
          return Promise.resolve({
            exceededTransferLimit: true,
            features: [{
              attributes: { OBJECTID: 1, owners_name_1: 'FIRST OWNER' },
              geometry: { rings: ring }
            }]
          })
        }
        return Promise.resolve({
          features: [{
            attributes: { OBJECTID: 201, owners_name_1: 'ON SCREEN' },
            geometry: { rings: ring }
          }]
        })
      }
    }
    const snapshot = await snapshotFeaturesFromMapView({
      view: { extent },
      map: { allLayers: { forEach (fn) { fn(parcels) } } }
    }, 'map-1', [
      { id: 'parcels', title: 'Parcels', enabled: true, mapType: 'heatmap' }
    ])

    expect(geometry).not.toBe(extent)
    expect(geometry?.xmin).toBeLessThan(-77.45)
    expect(geometry?.xmax).toBeGreaterThan(-77.45)
    expect((geometry?.xmax || 0) - (geometry?.xmin || 0)).toBeLessThan(0.2)
    expect(snapshot.coverage).not.toBe('layer')
    expect(starts).toEqual([0, 1])
    expect(records(snapshot).map((record) => record.attributes.name)).toEqual([
      'FIRST OWNER',
      'ON SCREEN'
    ])
  })

  it('loads a national weather extract around the indicator, not the service or the camera', async () => {
    const camera = { xmin: -125, ymin: 24, xmax: -66, ymax: 49 }
    let pageGeometry: { xmin?: number, xmax?: number, spatialReference?: { wkid?: number } } | null = null
    const where = "SGC = 'PFZ'"
    const zones = {
      id: 'zones',
      title: 'Public Forecast Zones',
      type: 'feature',
      visible: true,
      geometryType: 'polygon',
      objectIdField: 'OBJECTID',
      displayField: 'NAME',
      definitionExpression: where,
      fields: [{ name: 'OBJECTID' }, { name: 'NAME' }],
      fullExtent: {
        xmin: -14000000,
        ymin: 2700000,
        xmax: -7400000,
        ymax: 6500000,
        spatialReference: { wkid: 102100 }
      },
      createQuery () { return { where: this.definitionExpression || undefined } },
      queryFeatureCount () { return Promise.resolve(4157) },
      queryFeatures (query: { where?: string, geometry?: { type?: string, xmin?: number, xmax?: number, spatialReference?: { wkid?: number } }, outStatistics?: unknown }) {
        expect(query.where).toBe(where)
        expect(this.definitionExpression).toBe(where)
        if (query.outStatistics) return Promise.resolve({ features: [] })
        if (query.geometry?.type === 'point') {
          return Promise.resolve({ features: [] })
        }
        pageGeometry = query.geometry || null
        return Promise.resolve({
          features: [{
            attributes: { OBJECTID: 9, NAME: 'SDZ001' },
            geometry: { rings: [[[-102.4, 45.1], [-102.2, 45.1], [-102.2, 45.2], [-102.4, 45.1]]] }
          }]
        })
      }
    }
    const snapshot = await snapshotFeaturesFromMapView({
      view: { extent: camera },
      map: { allLayers: { forEach (fn) { fn(zones) } } }
    }, 'map-1', undefined, undefined, { longitude: -102.3, latitude: 45.13 }, undefined, 8046.72)

    expect(pageGeometry).not.toBeNull()
    expect(pageGeometry).not.toBe(camera)
    expect(pageGeometry?.spatialReference?.wkid).toBe(4326)
    expect(pageGeometry?.xmin).toBeLessThan(-102.3)
    expect(pageGeometry?.xmax).toBeGreaterThan(-102.3)
    expect((pageGeometry?.xmax || 0) - (pageGeometry?.xmin || 0)).toBeLessThan(3)
    expect(snapshot.coverage).not.toBe('layer')
    expect(records(snapshot).map((record) => record.attributes.name)).toEqual(['SDZ001'])
    expect(snapshot.sources.find((source) => source.id === 'zones')?.recordCount).toBe(4157)
  })

  it('keeps a state outline as the neighborhood piece under the indicator', async () => {
    const states = {
      id: 'states',
      title: 'US States and Territories',
      type: 'feature',
      visible: true,
      geometryType: 'polygon',
      objectIdField: 'OBJECTID',
      displayField: 'NAME',
      fields: [{ name: 'OBJECTID' }, { name: 'NAME' }],
      fullExtent: {
        xmin: -14000000,
        ymin: 2700000,
        xmax: -7400000,
        ymax: 6500000,
        spatialReference: { wkid: 102100 }
      },
      createQuery () { return {} },
      queryFeatureCount () { return Promise.resolve(59) },
      queryFeatures (query: { geometry?: { type?: string }, outStatistics?: unknown }) {
        if (query.outStatistics) return Promise.resolve({ features: [] })
        const continent = [[-130, 24], [-66, 24], [-66, 50], [-130, 50], [-130, 24]]
        if (query.geometry?.type === 'point') {
          return Promise.resolve({
            features: [{
              attributes: { OBJECTID: 46, NAME: 'South Dakota' },
              geometry: { rings: [continent] }
            }]
          })
        }
        return Promise.resolve({
          features: [{
            attributes: { OBJECTID: 46, NAME: 'South Dakota' },
            geometry: { rings: [continent] }
          }]
        })
      }
    }
    const snapshot = await snapshotFeaturesFromMapView({
      view: { extent: { xmin: -125, ymin: 24, xmax: -66, ymax: 49 } },
      map: { allLayers: { forEach (fn) { fn(states) } } }
    }, 'map-1', undefined, undefined, { longitude: -102.3, latitude: 45.13 }, undefined, 8046.72)

    const [record] = records(snapshot)
    const ring = (record.geometry?.coordinates as number[][][])[0]
    const longs = ring.map((point) => point[0])
    const lats = ring.map((point) => point[1])
    expect(record.attributes.name).toBe('South Dakota')
    expect(Math.max(...longs) - Math.min(...longs)).toBeLessThan(3)
    expect(Math.min(...longs)).toBeLessThan(-102.3)
    expect(Math.max(...longs)).toBeGreaterThan(-102.3)
    expect(Math.min(...lats)).toBeLessThan(45.13)
    expect(Math.max(...lats)).toBeGreaterThan(45.13)
  })

  it('names a state from its display field, not the layer title or a layer id', () => {
    const states = {
      id: '1a29a0439eb-layer-3',
      title: 'US States and Territories',
      type: 'feature',
      visible: true,
      geometryType: 'polygon',
      objectIdField: 'OBJECTID',
      displayField: 'Name',
      popupTemplate: { title: 'US States and Territories: {Missing}' },
      features: [{
        attributes: { OBJECTID: 46, Name: 'South Dakota', Uid: '1a29a0439eb-layer-3-46' },
        geometry: { rings: [[[-104, 43], [-98, 43], [-98, 46], [-104, 46], [-104, 43]]] }
      }]
    }
    const events = {
      id: '1a29a0403e7-layer-2',
      title: 'Events Ordered by Size and Severity',
      type: 'feature',
      visible: true,
      geometryType: 'polygon',
      objectIdField: 'OBJECTID',
      displayField: 'Event',
      features: [{
        attributes: { OBJECTID: 53, Event: 'Wind Advisory' },
        geometry: { rings: [[[-102.5, 45], [-102.1, 45], [-102.1, 45.3], [-102.5, 45.3], [-102.5, 45]]] }
      }]
    }
    const snapshot = snapshotFromMapView({
      map: { allLayers: { forEach (fn) { fn(states); fn(events) } } }
    }, 'map-1')
    expect(records(snapshot).map((record) => record.attributes.name).sort()).toEqual([
      'South Dakota',
      'Wind Advisory'
    ])
  })

  it('counts the service, including its time extent, not the neighborhood page', async () => {
    const timeExtent = { start: new Date('2026-01-01T00:00:00Z'), end: null }
    let counted: { geometry?: unknown, timeExtent?: unknown } | undefined
    const events = {
      id: 'events',
      title: 'Events Ordered by Size and Severity',
      type: 'feature',
      visible: true,
      geometryType: 'polygon',
      objectIdField: 'OBJECTID',
      displayField: 'Event',
      timeExtent,
      fullExtent: {
        xmin: -14000000,
        ymin: 2700000,
        xmax: -7400000,
        ymax: 6500000,
        spatialReference: { wkid: 102100 }
      },
      createQuery () { return { where: '1=1' } },
      queryFeatureCount (query: { geometry?: unknown, timeExtent?: unknown }) {
        counted = query
        return Promise.resolve(76)
      },
      queryFeatures () {
        return Promise.resolve({
          features: [{
            attributes: { OBJECTID: 1, Event: 'Flood Warning' },
            geometry: { rings: [[[-102.4, 45.1], [-102.2, 45.1], [-102.2, 45.2], [-102.4, 45.1]]] }
          }]
        })
      }
    }
    const snapshot = await snapshotFeaturesFromMapView({
      view: { extent: { xmin: -125, ymin: 24, xmax: -66, ymax: 49 } },
      map: { allLayers: { forEach (fn) { fn(events) } } }
    }, 'map-1', undefined, undefined, { longitude: -102.3, latitude: 45.13 }, undefined, 8046.72)

    expect(records(snapshot)).toHaveLength(1)
    expect(snapshot.sources.find((source) => source.id === 'events')?.recordCount).toBe(76)
    expect(counted?.geometry).toBeNull()
    expect(counted?.timeExtent).toBe(timeExtent)
  })

  it('still pages a city whole when its extent is local, including a state-plane extent', async () => {
    let geometry: unknown = 'unset'
    const parcels = {
      id: 'impervious',
      title: 'percentImpervious_allMP_compare_naip',
      type: 'feature',
      visible: true,
      geometryType: 'polygon',
      objectIdField: 'OBJECTID',
      displayField: 'owners_name_1',
      fields: [{ name: 'OBJECTID' }, { name: 'owners_name_1' }],
      fullExtent: {
        xmin: 280000,
        ymin: 4290000,
        xmax: 290000,
        ymax: 4300000,
        spatialReference: { wkid: 26918 }
      },
      createQuery () { return {} },
      queryFeatureCount () { return Promise.resolve(5031) },
      queryFeatures (query: { geometry?: unknown, outStatistics?: unknown }) {
        if (query.outStatistics) return Promise.resolve({ features: [] })
        geometry = query.geometry
        return Promise.resolve({
          features: [{
            attributes: { OBJECTID: 1, owners_name_1: 'CITY OF MANASSAS PARK' },
            geometry: { rings: [[[-77.45, 38.77], [-77.44, 38.77], [-77.44, 38.78], [-77.45, 38.77]]] }
          }]
        })
      }
    }
    const snapshot = await snapshotFeaturesFromMapView({
      view: { extent: { xmin: -77.48, ymin: 38.74, xmax: -77.42, ymax: 38.8 } },
      map: { allLayers: { forEach (fn) { fn(parcels) } } }
    }, 'map-1')

    expect(geometry).toBeNull()
    expect(snapshot.coverage).toBe('layer')
    expect(records(snapshot)[0]?.attributes.name).toBe('CITY OF MANASSAS PARK')
  })

  it('does not query before a step that is already inside the loaded neighborhood', () => {
    const coverage = neighborhoodAround({ longitude: -102.3, latitude: 45.13 }, 8046.72)
    const here = { longitude: -102.3, latitude: 45.13, heading: 0 }
    const next = stepTarget(here, 'up', 8046.72)
    expect(needsSpeechCoverage(coverage, next)).toBe(false)
    expect(needsSpeechCoverage('layer', next)).toBe(false)
    const far = stepTarget(here, 'up', 8046.72 * 20)
    expect(needsSpeechCoverage(coverage, far)).toBe(true)
    expect(stepTarget(here, 'up', 111320)?.latitude).toBeCloseTo(46.13, 1)
  })

  it('keeps the Hawaii filter when the source omits Map Type and defaults to indoor', async () => {
    const where = "State = 'Hawaii'"
    const tracts = {
      id: 'tracts',
      title: 'Tract',
      type: 'feature',
      visible: true,
      geometryType: 'polygon',
      fields: [{ name: 'State' }, { name: 'OBJECTID' }],
      definitionExpression: where,
      createQuery () {
        return { where: this.definitionExpression || undefined }
      },
      queryFeatures (query: { where?: string }) {
        expect(query.where).toBe(where)
        expect(this.definitionExpression).toBe(where)
        return Promise.resolve({ features: [] })
      }
    }
    await snapshotFeaturesFromMapView({
      map: { allLayers: { forEach (fn) { fn(tracts) } } }
    }, 'map-1', [
      { id: 'tracts', title: 'Tract', enabled: true, mapType: 'indoor' }
    ])
    expect(tracts.definitionExpression).toBe(where)
  })

  it('does not treat a State filter shared by Tract and County as a floor', async () => {
    const where = "State = 'Hawaii'"
    const layer = (id: string, title: string) => ({
      id,
      title,
      type: 'feature',
      visible: true,
      geometryType: 'polygon',
      fields: [{ name: 'State' }, { name: 'OBJECTID' }],
      definitionExpression: where,
      createQuery () {
        return { where: this.definitionExpression || undefined }
      },
      queryFeatures (query: { where?: string }) {
        expect(query.where).toBe(where)
        expect(this.definitionExpression).toBe(where)
        return Promise.resolve({ features: [] })
      }
    })
    const tract = layer('tracts', 'Tract')
    const county = layer('counties', 'County')
    await snapshotFeaturesFromMapView({
      map: { allLayers: { forEach (fn) { fn(tract); fn(county) } } }
    }, 'map-1')
    expect(tract.definitionExpression).toBe(where)
    expect(county.definitionExpression).toBe(where)
  })

  it('writes the runtime contract snapshot: keys, rules reference and two-number positions', () => {
    const snapshot = snapshotFromMapView({
      map: {
        allLayers: {
          forEach (fn) {
            fn({
              id: 'units',
              title: 'Units',
              type: 'feature',
              visible: true,
              geometryType: 'polygon',
              features: [{
                attributes: { OBJECTID: 4, NAME: '201A', USE_TYPE: 'Office', ZIP: '02134', minstep: 3 },
                geometry: { rings: [[[-117.2, 34.05, 12], [-117.19, 34.05, 12], [-117.19, 34.06, 12], [-117.2, 34.05, 12]]] }
              }]
            })
          }
        }
      }
    }, 'map-1', [
      { id: 'units', title: 'Units', mapType: 'indoor', rulesFileUrl: 'https://audiom.net/rules/esri-indoor.json' }
    ])

    // displayField is contract 1.3; the runtime host drops it for an older runtime.
    expect(Object.keys(snapshot.sources[0]).sort()).toEqual([
      'displayField', 'disposition', 'geometryFamily', 'id', 'mapType', 'name', 'recordCount', 'records', 'rulesRef', 'status'
    ])
    expect(snapshot.sources[0]).toEqual(expect.objectContaining({
      id: 'units',
      geometryFamily: 'polygon',
      mapType: 'indoor',
      rulesRef: { type: 'url', url: 'https://audiom.net/rules/esri-indoor.json' },
      status: { type: 'complete' }
    }))
    const [record] = snapshotRecords(snapshot)
    expect(record.key).toEqual({ mainDataSourceId: 'map-1', backingLayerId: 'units', recordId: '4' })
    expect(record.geometry?.coordinates).toEqual([[[-117.2, 34.05], [-117.19, 34.05], [-117.19, 34.06], [-117.2, 34.05]]])
    // The runtime evaluates the rules file on the service's own columns.
    expect(record.attributes.USE_TYPE).toBe('Office')
    expect(record.attributes.ZIP).toBe('02134')
    expect(record.attributes.minstep).toBeUndefined()
    expect(record.attributes._minstep).toBe(3)
  })

  it('stamps rule outputs on the paint copies, not on the records the runtime evaluates', async () => {
    const asked: Array<{ url: string, mapType: string, rows: number }> = []
    const snapshot = await snapshotFeaturesFromMapView({
      map: {
        allLayers: {
          forEach (fn) {
            fn({
              id: 'units',
              title: 'Units',
              type: 'feature',
              visible: true,
              geometryType: 'polygon',
              createQuery () { return {} },
              queryFeatures () {
                return Promise.resolve({
                  features: [{
                    attributes: { OBJECTID: 1, NAME: '201A', USE_TYPE: 'Office' },
                    geometry: { rings: [[[-117.2, 34.05], [-117.19, 34.05], [-117.19, 34.06], [-117.2, 34.05]]] }
                  }]
                })
              }
            })
          }
        }
      }
    }, 'map-1', [
      { id: 'units', title: 'Units', enabled: true, mapType: 'indoor', rulesFileUrl: 'https://audiom.net/rules/esri-indoor.json' }
    ], undefined, undefined, async (url, mapType, attributes) => {
      asked.push({ url, mapType, rows: attributes.length })
      return attributes.map(() => ({ fill: '#e7ecef', ruleType: 'office' }))
    })

    expect(asked).toEqual([{ url: 'https://audiom.net/rules/esri-indoor.json', mapType: 'indoor', rows: 1 }])
    expect(records(snapshot)[0].attributes.fill).toBeUndefined()
    const painted = snapshot.queriedLayers?.[0].features?.[0].attributes
    expect(painted?.fill).toBe('#e7ecef')
    expect(snapshot.queriedLayers?.[0].rulesRef).toBe('https://audiom.net/rules/esri-indoor.json')
  })

  it('carries the Hawaii tract layer\'s own field catalog, typed for the contract, and its display field', () => {
    const tracts = hawaiiTractLayer()
    const snapshot = snapshotFromMapView({
      map: { allLayers: { forEach (fn) { fn(tracts) } } }
    }, 'widget-1', [{ id: 'tracts', title: 'Tracts', enabled: true, mapType: 'heatmap' }])
    const [source] = snapshot.sources
    expect(source.displayField).toBe('NAME')
    expect(source.fields?.slice(0, 8)).toEqual([
      { name: 'OBJECTID', alias: 'Object ID', type: 'other' },
      { name: 'GEOID', alias: 'Geographic Identifier - FIPS Code', type: 'string' },
      { name: 'ALAND', alias: 'Area of Land (Square Meters)', type: 'number' },
      { name: 'AWATER', alias: 'Area of Water (Square Meters)', type: 'number' },
      { name: 'NAME', alias: 'Name', type: 'string' },
      { name: 'State', alias: 'State', type: 'string' },
      { name: 'County', alias: 'County', type: 'string' },
      { name: 'B03002_001E', alias: 'Total Population', type: 'number' }
    ])
    // Every service field is sent, in the layer's order.
    expect(source.fields?.map((field) => field.name)).toEqual(tracts.fields.map((field: { name: string }) => field.name))
  })

  it('types the JavaScript API field names and falls back to the name for a missing alias', () => {
    const fields = [
      { name: 'FID', type: 'oid' }, { name: 'a', type: 'double' }, { name: 'b', type: 'single' },
      { name: 'c', type: 'integer' }, { name: 'd', type: 'small-integer' }, { name: 'e', type: 'big-integer' },
      { name: 'f', type: 'long' }, { name: 'g', type: 'string' }, { name: 'h', type: 'date' },
      { name: 'i', type: 'date-only' }, { name: 'j', type: 'time-only' }, { name: 'k', type: 'timestamp-offset' },
      { name: 'l', type: 'global-id' }, { name: 'm', type: 'guid' }, { name: 'n', type: 'geometry' },
      { name: 'o', type: 'blob' }, { name: 'p', type: 'raster' }, { name: 'q', type: 'xml' },
      { name: 'r', alias: 'Area', type: 'esriFieldTypeSmallInteger' }, { name: 's', type: 'esriFieldTypeDate' }
    ]
    const snapshot = snapshotFromMapView({
      map: { allLayers: { forEach (fn) { fn({ id: 'plain', title: 'Plain', type: 'feature', visible: true, geometryType: 'polygon', fields }) } } }
    }, 'widget-1')
    const [source] = snapshot.sources
    // A 64-bit integer is not a statistic: layerloader's rule, which the
    // website applies to the same service, does not offer it.
    expect(source.fields?.map((field) => field.type)).toEqual([
      'other', 'number', 'number', 'number', 'number', 'other', 'number', 'string', 'date',
      'date', 'date', 'date', 'other', 'other', 'other', 'other', 'other', 'other', 'number', 'date'
    ])
    expect(source.fields?.[0]).toEqual({ name: 'FID', alias: 'FID', type: 'other' })
    expect(source.fields?.[18]).toEqual({ name: 'r', alias: 'Area', type: 'number' })
    // A layer without a display field says so.
    expect(source.displayField).toBeNull()
  })

  it('keeps a tract\'s text columns as text and its numbers as numbers when the source has no rules file', () => {
    const tracts = hawaiiTractLayer()
    const snapshot = snapshotFromMapView({
      map: { allLayers: { forEach (fn) { fn(tracts) } } }
    }, 'widget-1', [{ id: 'tracts', title: 'Tracts', enabled: true, mapType: 'heatmap' }])
    const [first] = snapshotRecords(snapshot)
    expect(first.attributes).toEqual(expect.objectContaining({
      NAME: 'Census Tract 201',
      State: 'Hawaii',
      County: 'Hawaii County',
      GEOID: '15001020100',
      ALAND: 251395863,
      B03002_001E: 4752
    }))
  })

  it('numbers a numeric field the service sent as text, and leaves a text field holding digits as text', () => {
    const snapshot = snapshotFromMapView({
      map: {
        allLayers: {
          forEach (fn) {
            fn({
              id: 'tracts',
              title: 'Tracts',
              type: 'feature',
              visible: true,
              geometryType: 'polygon',
              fields: [{ name: 'GEOID', type: 'string' }, { name: 'ALAND', type: 'double' }],
              features: [{
                attributes: { OBJECTID: 1, GEOID: '15001020100', ALAND: '251395863' },
                geometry: { rings: [[[-155.2, 19.7], [-155.1, 19.7], [-155.1, 19.8], [-155.2, 19.7]]] }
              }]
            })
          }
        }
      }
    }, 'widget-1')
    const [record] = snapshotRecords(snapshot)
    expect(record.attributes.GEOID).toBe('15001020100')
    expect(record.attributes.ALAND).toBe(251395863)
  })
})

import { describe, expect, it } from 'vitest'
import {
  imageServiceDefinitionFrom,
  imageryExportParams,
  snapshotExportUrl,
  webMercatorTileTemplate
} from './imageService'

const extent = { xmin: 0, ymin: 0, xmax: 1000, ymax: 500 }
ServiceDefinitionFrom', () => {
  it('reads an ImageServer tileInfo object and ignores Jimu\'s array type', () => {
    const parsed = imageServiceDefinitionFrom({
      extent: { xmin: 0, ymin: 0, xmax: 10, ymax: 5, spatialReference: { wkid: 4326 } },
      pixelSizeX: 2,
      maxImageWidth: 2048,
      copyrightText: 'NAIP',
      tileInfo: { cols: 256, rows: 256, lods: [{ level: 0, resolution: 100 }] }
    })
    expect(parsed?.pixelSizeX).toBe(2)
    expect(parsed?.tileInfo?.cols).toBe(256)
    expect(parsed?.copyrightText).toBe('NAIP')

    const arrayTileInfo = imageServiceDefinitionFrom({
      extent: { xmin: 0, ymin: 0, xmax: 1, ymax: 1 },
      tileInfo: []
    })
    expect(arrayTileInfo?.tileInfo).toBeUndefined()
  })
})

describe('image
describe('imageryExportParams', () => {
  it('serializes a renderer and maps the interpolation name', () => {
    expect(imageryExportParams({
      renderingRule: { toJSON: () => ({ rasterFunction: 'Stretch' }) },
      interpolation: 'nearest',
      bandIds: [3, 2, 1]
    })).toEqual({
      renderingRule: '{"rasterFunction":"Stretch"}',
      interpolation: 'RSP_NearestNeighbor',
      bandIds: '3,2,1'
    })
  })

  it('drops a rendering rule that would not fit in an embed URL', () => {
    expect(imageryExportParams({
      renderingRule: 'x'.repeat(6001),
      interpolation: 'bilinear'
    })).toEqual({ interpolation: 'RSP_BilinearInterpolation' })
  })
})

describe('webMercatorTileTemplate', () => {
  it('builds a MapLibre template for the standard pyramid', () => {
    const resolution0 = 156543.03392800014
    const tiles = webMercatorTileTemplate(
      'https://services.arcgisonline.com/arcgis/rest/services/NAIP/ImageServer?token=abc',
      {
        tileInfo: {
          cols: 256,
          rows: 256,
          spatialReference: { wkid: 102100 },
          lods: [
            { level: 0, resolution: resolution0 },
            { level: 1, resolution: resolution0 / 2 }
          ]
        }
      }
    )
    expect(tiles).toEqual({
      url: 'https://services.arcgisonline.com/arcgis/rest/services/NAIP/ImageServer/tile/{z}/{y}/{x}?token=abc',
      tileSize: 256,
      minZoom: 0,
      maxZoom: 1
    })
  })

  it('refuses a custom grid so the embed can export the view instead', () => {
    expect(webMercatorTileTemplate('https://example.com/services/naip/ImageServer', {
      tileInfo: {
        cols: 256,
        rows: 256,
        spatialReference: { wkid: 26915 },
        lods: [{ level: 0, resolution: 100 }]
      }
    })).toBeUndefined()
  })
})

describe('snapshotExportUrl', () => {
  it('keeps the rendering rule on the fallback image', () => {
    const url = new URL(snapshotExportUrl(
      'https://example.com/arcgis/rest/services/naip/ImageServer',
      extent,
      3857,
      { pixelSizeX: 1, pixelSizeY: 1, maxImageWidth: 100, maxImageHeight: 100 },
      { renderingRule: '{"rasterFunction":"NDVI"}' }
    ))
    expect(url.pathname).toContain('/exportImage')
    expect(url.searchParams.get('renderingRule')).toBe('{"rasterFunction":"NDVI"}')
    expect(url.searchParams.get('bboxSR')).toBe('3857')
    expect(url.searchParams.get('size')).toBe('100,50')
  })
})

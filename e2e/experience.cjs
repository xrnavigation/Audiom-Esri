/**
 * Temporary published Experience Builder apps for the bundled-widget tests.
 *
 * Live means the runtime window, not the builder Live view button. The
 * published config is apps/<id>/config.json with no __not_publish flag.
 * e2e-live matches the local Esri Building app (indoor); e2e-heatmap opens the
 * public Hawaii Census web map as a heatmap. Neither stores an API key.
 */
const { mkdirSync, rmSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const https = require('node:https')

const APP_ID = 'e2e-live'
const HEATMAP_APP_ID = 'e2e-heatmap'
const ORIGIN = process.env.AUDIOM_EXB_ORIGIN || 'https://localhost:3001'
const APPS_ROOT = join(__dirname, '../ArcGIS/server/public/apps')
const ESRI_BUILDING_ITEM = '5c51c0d1b66b4c488f3b1a43e0a27a31'
const PORTAL_URL = 'https://xrnavigation.maps.arcgis.com'
const INDOORS = 'https://services7.arcgis.com/HDgMIJDCbHtnomY9/ArcGIS/rest/services/ArcGIS_Indoors_Sample_Data_WFL1/FeatureServer'
/**
 * Public "Hawaii Census" web map: Esri's ACS race and Hispanic origin tracts,
 * filtered to State = 'Hawaii' (436 tracts). Raw service JSON is in
 * fixtures/hawaii-census.
 */
const HAWAII_CENSUS_ITEM = '109e2657d2a14e31875bbd10517fd1ba'
const ACS_TRACTS = 'https://services.arcgis.com/P3ePLMYs2RVChkJx/ArcGIS/rest/services/ACS_Population_by_Race_and_Hispanic_Origin_Boundaries/FeatureServer/2'

const indoorWidget = {
  title: 'Esri Building',
  mapItemId: ESRI_BUILDING_ITEM,
  centerLatitude: 34.05669873306259,
  centerLongitude: -117.19468783901752,
  zoom: 18,
  sourceConfigs: [
    { name: 'Sites', source: '19c06d1cbae-layer-3', sourceUrl: INDOORS + '/4', enabled: false, rulesFileUrl: '/rules/esri-indoor.json' },
    { name: 'Facilities', source: '19c06d1cbaf-layer-4', sourceUrl: INDOORS + '/3', enabled: false, rulesFileUrl: '/rules/esri-indoor.json' },
    { name: 'Levels', source: '19c06d1cbaf-layer-5', sourceUrl: INDOORS + '/2', enabled: true, rulesFileUrl: '/rules/esri-indoor.json' },
    { name: 'Units', source: '19c06d1cbaf-layer-6', sourceUrl: INDOORS + '/1', enabled: true, rulesFileUrl: '/rules/esri-indoor.json' },
    { name: 'Details', source: '19c06d1cbb0-layer-7', sourceUrl: INDOORS + '/0', enabled: false, rulesFileUrl: '/rules/esri-indoor.json' }
  ]
}

/** The avatar starts inside Census Tract 405, Lihue, Kauai. */
const heatmapWidget = {
  title: 'Hawaii Census',
  mapItemId: HAWAII_CENSUS_ITEM,
  centerLatitude: 21.9809,
  centerLongitude: -159.37,
  zoom: 13,
  sourceConfigs: [
    { name: 'Tract', source: '19c0747361e-layer-7', sourceUrl: ACS_TRACTS, enabled: true, mapType: 'heatmap' }
  ]
}

const EXPERIENCES = [
  { appId: APP_ID, title: 'Audiom e2e live', widget: indoorWidget },
  { appId: HEATMAP_APP_ID, title: 'Audiom e2e heatmap', widget: heatmapWidget }
]

function liveConfig (widget) {
  return {
    pages: {
      page_0: {
        id: 'page_0',
        mode: 'FIT_WINDOW',
        type: 'NORMAL',
        layout: { LARGE: 'layout_0' },
        isDefault: true,
        isVisible: true,
        label: 'Page'
      }
    },
    layouts: {
      layout_0: {
        type: 'FIXED',
        content: {
          0: {
            type: 'WIDGET',
            widgetId: 'widget_1',
            bbox: { left: '0%', right: '0%', top: '0%', bottom: '0%', width: '100%', height: '100%' },
            setting: {
              autoProps: { left: false, right: false, top: false, bottom: false, height: 'STRETCH', width: 'STRETCH' },
              vCenter: false,
              hCenter: false
            }
          }
        },
        order: ['0']
      }
    },
    exbVersion: '1.20.0',
    mainSizeMode: 'LARGE',
    theme: 'themes/master/',
    forBuilderAttributes: { lockLayout: false },
    template: 'blankfullscreen',
    widgets: {
      widget_1: {
        uri: 'widgets/audiom/',
        version: '1.20.0',
        label: 'Audiom',
        id: 'widget_1',
        config: {
          existingMapId: 'widget_1',
          runtimeLocation: 'bundled',
          assetBaseUrl: process.env.AUDIOM_ASSET_BASE_URL || 'http://localhost:3002',
          ...widget
        },
        useMapWidgetIds: ['widget_1'],
        useDataSourcesEnabled: true,
        useDataSources: [{ dataSourceId: 'dataSource_1', mainDataSourceId: 'dataSource_1' }]
      }
    },
    widgetsManifest: {},
    views: {},
    sections: {},
    dialogs: {},
    messageConfigs: {},
    attributes: { portalUrl: PORTAL_URL },
    mainLocale: 'en',
    dataSources: {
      dataSource_1: {
        id: 'dataSource_1',
        type: 'WEB_MAP',
        sourceLabel: widget.title,
        itemId: widget.mapItemId,
        portalUrl: PORTAL_URL
      }
    },
    pageStructure: [{ page_0: [] }]
  }
}

/** Publishes the indoor app and the heatmap app. */
function publishLiveExperience () {
  for (const { appId, title, widget } of EXPERIENCES) {
    const body = JSON.stringify(liveConfig(widget), null, 2)
    if (body.includes('apiKey') || body.includes('__not_publish')) {
      throw new Error('Refusing to publish a fixture that contains an API key or a draft flag')
    }
    const dir = join(APPS_ROOT, appId)
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(join(dir, 'resources', 'config'), { recursive: true })
    writeFileSync(join(dir, 'config.json'), body)
    writeFileSync(join(dir, 'resources', 'config', 'config.json'), body)
    writeFileSync(join(dir, 'info.json'), JSON.stringify({
      id: appId,
      title,
      name: title,
      type: 'Web Experience',
      isLocalApp: true
    }, null, 2))
  }
}

function removeLiveExperience () {
  for (const { appId } of EXPERIENCES) rmSync(join(APPS_ROOT, appId), { recursive: true, force: true })
}

function getText (url) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, { rejectUnauthorized: false }, (response) => {
      const chunks = []
      response.on('data', (chunk) => chunks.push(chunk))
      response.on('end', () => {
        resolve({ status: response.statusCode, text: Buffer.concat(chunks).toString('utf8') })
      })
    })
    request.on('error', reject)
  })
}

async function assertServerHasLiveConfig () {
  for (const { appId } of EXPERIENCES) {
    const served = await getText(`${ORIGIN}/apps/${appId}/config.json`)
    if (served.status !== 200) {
      throw new Error(`Experience Builder did not serve the ${appId} app (${served.status}). Start the server on ${ORIGIN}.`)
    }
    if (served.text.includes('__not_publish')) throw new Error('The served config is still a draft')
    if (served.text.includes('apiKey')) throw new Error('The served config contains an API key')
  }
}

module.exports = { APP_ID, HEATMAP_APP_ID, ORIGIN, publishLiveExperience, removeLiveExperience, assertServerHasLiveConfig }
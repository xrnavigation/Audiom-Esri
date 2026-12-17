/**
 * Runtime widget integration tests.
 *
 * Strategy:
 * - Stub `jimu-arcgis` so JimuMapViewComponent renders nothing and we don't
 *   pull the JSAPI into jsdom.
 * - Stub `mapSyncManager` so the widget's effect doesn't try to reach
 *   real map state — we control change-listener invocation directly.
 * - Use `wrapWidget` + `widgetRender` from jimu-for-test so Redux store,
 *   theme, and intl providers are wired up like the runtime.
 */
import { React, getAppStore, type ImmutableArray } from 'jimu-core'
import { waitFor } from '@testing-library/react'

const publishedMapViews: Array<{ mapWidgetId?: string, isActive?: boolean, isEnablePopup?: boolean }> = []

jest.mock('jimu-arcgis', () => ({
  __esModule: true,
  JimuMapViewComponent: (): null => null,
  MapViewManager: {
    getInstance: () => ({
      createJimuMapView: (options: { mapWidgetId?: string, isActive?: boolean, isEnablePopup?: boolean }) => {
        publishedMapViews.push(options)
        return Promise.resolve(null)
      },
      destroyJimuMapView: jest.fn()
    })
  }
}))

const fakeManager = {
  attach: jest.fn().mockReturnValue(true),
  detach: jest.fn(),
  resetInitialSync: jest.fn(),
  isInitialSyncDone: jest.fn().mockReturnValue(false),
  markInitialSyncDone: jest.fn(),
  getCurrentConfig: jest.fn().mockReturnValue(null),
  hasChanges: jest.fn().mockReturnValue(false),
  addChangeListener: jest.fn(),
  removeChangeListener: jest.fn()
}

/**
 * Jest cannot load the published runtime (its exports name only an `import`
 * condition). A stand-in answers every contract call as applied.
 */
const runtimeConfigs: Array<{ container: HTMLElement, start?: unknown }> = []
jest.mock('@xrnavigation/audiom-runtime/in-process', () => ({
  createInProcessRuntime: (config: { container: HTMLElement, start?: unknown }) => {
    runtimeConfigs.push(config)
    return new Proxy({}, {
      get: () => (message: object) => Promise.resolve({ ...message, payload: { status: 'applied' } })
    })
  }
}), { virtual: true })
jest.mock('@xrnavigation/audiom-runtime/labels', () => ({ labelStyle: (): null => null }), { virtual: true })

jest.mock('../../src/utils/mapSyncManager', () => ({
  __esModule: true,
  AUTO_SYNC_LAYERS: true,
  getMapSyncManager: () => fakeManager
}))

import { widgetRender, wrapWidget } from 'jimu-for-test'
import _Widget from '../../src/runtime/widget'
import { JimuConfig } from '../../src/utils/JimuConfig'
import { makeImmutableConfig } from '../helpers/configFactories'
import { RuntimeLocation } from '../../src/setting/runtimeLocation'
import { setMapModuleLoader } from '../../src/runtime/esriMapSurface'

const render = widgetRender()

function setBuilder(value: boolean) {
  ;(JimuConfig as any).instance = null
  ;(window as any).jimuConfig = { ...(window as any).jimuConfig, isInBuilder: value }
}

describe('Audiom runtime widget', () => {
  beforeEach(() => {
    publishedMapViews.length = 0
    Object.values(fakeManager).forEach(v => {
      if (typeof v === 'function' && (v as any).mockClear) (v as any).mockClear()
    })
    fakeManager.attach.mockReturnValue(true)
    fakeManager.hasChanges.mockReturnValue(false)
    setBuilder(false)
  })

  it('renders an iframe with the embed URL', async () => {
    const Widget = wrapWidget(_Widget, { config: makeImmutableConfig({ apiKey: 'k' }) as any })
    const { container } = render(<Widget widgetId="audiom-1" />)
    const iframe = await waitFor(() => {
      const node = container.querySelector('iframe')
      expect(node).not.toBeNull()
      return node!
    })
    expect(iframe.getAttribute('src')!.startsWith('https://')).toBe(true)
    expect(iframe.getAttribute('name')).toBe('audiom')
  })

  it('locks down the iframe with a strict sandbox and no-referrer policy (security)', async () => {
    const Widget = wrapWidget(_Widget, { config: makeImmutableConfig() as any })
    const { container } = render(<Widget widgetId="audiom-2" />)
    const iframe = await waitFor(() => {
      const node = container.querySelector('iframe')
      expect(node).not.toBeNull()
      return node!
    })
    const sandbox = iframe.getAttribute('sandbox')!.split(/\s+/)
    expect(sandbox).toEqual(expect.arrayContaining([
      'allow-scripts',
      'allow-same-origin',
      'allow-popups',
      'allow-popups-to-escape-sandbox',
      'allow-forms'
    ]))
    expect(sandbox).not.toContain('allow-top-navigation')
    expect(iframe.getAttribute('referrerPolicy')).toBe('no-referrer')
  })

  it('uses the config title as iframe title when provided', async () => {
    const Widget = wrapWidget(_Widget, { config: makeImmutableConfig({ title: 'My Map' }) as any })
    const { container } = render(<Widget widgetId="audiom-3" />)
    const iframe = await waitFor(() => {
      const node = container.querySelector('iframe')
      expect(node).not.toBeNull()
      return node!
    })
    expect(iframe.getAttribute('title')).toBe('My Map')
  })

  it('renders no message popup when there are no detected changes', () => {
    const Widget = wrapWidget(_Widget, { config: makeImmutableConfig() as any })
    const { queryByRole } = render(<Widget widgetId="audiom-4" />)
    expect(queryByRole('alert')).toBeNull()
  })

  it('does not attach to the map when useExistingMap is false', () => {
    const Widget = wrapWidget(_Widget, {
      config: makeImmutableConfig({ useExistingMap: false }) as any
    })
    render(<Widget widgetId="audiom-5" />)
    expect(fakeManager.attach).not.toHaveBeenCalled()
  })

  it('attaches the MapSyncManager when useExistingMap is true and existingMapId is set', () => {
    const Widget = wrapWidget(_Widget, {
      config: makeImmutableConfig({ useExistingMap: true, existingMapId: 'map-w' }) as any
    })
    render(<Widget widgetId="audiom-6" />)
    expect(fakeManager.attach).toHaveBeenCalledWith('map-w', expect.anything())
    expect(fakeManager.addChangeListener).toHaveBeenCalled()
  })

  it('removes the change listener on unmount', () => {
    const Widget = wrapWidget(_Widget, {
      config: makeImmutableConfig({ useExistingMap: true, existingMapId: 'map-w' }) as any
    })
    const { unmount } = render(<Widget widgetId="audiom-7" />)
    unmount()
    expect(fakeManager.removeChangeListener).toHaveBeenCalled()
  })

  it('asks to set a map source instead of mounting a map when bundled mode has none', () => {
    const Widget = wrapWidget(_Widget, {
      config: makeImmutableConfig({
        runtimeLocation: RuntimeLocation.Bundled,
        mapItemId: ''
      }) as any
    })
    const { container, getByText } = render(<Widget widgetId="audiom-bundled-empty" />)
    expect(getByText('Set a map source first.')).not.toBeNull()
    expect(container.querySelector('#audiom-esri-map')).toBeNull()
    expect(container.querySelector('iframe')).toBeNull()
  })

  it('shows the map as soon as a bundled source is connected, even before mapItemId is saved', async () => {
    setMapModuleLoader(async () => [
      class Map { constructor (public properties: unknown) {} },
      class MapView {
        constructor (properties: { container: HTMLElement }) {
          properties.container.dataset.mapMounted = 'true'
        }
        destroy () {}
      }
    ])
    const store = getAppStore() as unknown as { getState: () => unknown }
    const state = store.getState() as { appConfig?: { dataSources?: Record<string, unknown> } }
    const previous = state.appConfig
    state.appConfig = {
      ...previous,
      dataSources: {
        dataSource_2: { itemId: 'item-99', portalUrl: 'https://data.example.com' }
      }
    }
    const Widget = wrapWidget(_Widget, {
      config: makeImmutableConfig({
        runtimeLocation: RuntimeLocation.Bundled,
        mapItemId: ''
      }) as any,
      useDataSources: [{ dataSourceId: 'dataSource_2', mainDataSourceId: 'dataSource_2' }] as any
    })
    const { container, queryByText, unmount } = render(<Widget widgetId="audiom-bundled-added" />)
    expect(queryByText('Set a map source first.')).toBeNull()
    expect(container.querySelector('#audiom-esri-map')).not.toBeNull()
    await new Promise((resolve) => setTimeout(resolve, 0))
    unmount()
    state.appConfig = previous
    setMapModuleLoader(null)
  })

  it('returns to the empty message as soon as the bundled source is removed', () => {
    const Widget = wrapWidget(_Widget, {
      config: makeImmutableConfig({
        runtimeLocation: RuntimeLocation.Bundled,
        mapItemId: ''
      }) as any,
      useDataSources: [] as any
    })
    const { getByText, container } = render(<Widget widgetId="audiom-bundled-removed" />)
    expect(getByText('Set a map source first.')).not.toBeNull()
    expect(container.querySelector('#audiom-esri-map')).toBeNull()
  })

  it('renders an Esri map in the widget for bundled mode', async () => {
    const created: Array<{ container: HTMLElement, map: unknown }> = []
    const views: Array<{ padding?: unknown }> = []
    // jsdom has no ResizeObserver; the browsers the widget runs in do.
    const resized: Array<() => void> = []
    ;(globalThis as any).ResizeObserver = class {
      constructor (callback: () => void) { resized.push(callback) }
      observe () {}
      unobserve () {}
      disconnect () {}
    }
    setMapModuleLoader(async (modules) => {
      if (modules[0] === 'esri/layers/GraphicsLayer') {
        return [class GraphicsLayer {
          constructor (public properties: unknown) {}
          removeAll () {}
          add () {}
        }]
      }
      return [
      class Map { constructor (public properties: unknown) {} },
      class MapView {
        container: HTMLElement
        map: unknown
        padding?: unknown
        constructor (properties: { container: HTMLElement, map: unknown }) {
          this.container = properties.container
          this.map = properties.map
          created.push(properties)
          views.push(this)
          properties.container.getBoundingClientRect = () => ({ left: 0, top: 0, right: 400, bottom: 800 }) as DOMRect
          properties.container.dataset.mapMounted = 'true'
        }
        destroy () {}
      }
    ]
    })

    const Widget = wrapWidget(_Widget, {
      config: makeImmutableConfig({
        runtimeLocation: RuntimeLocation.Bundled,
        mapItemId: 'item-1',
        centerLongitude: -77.45,
        centerLatitude: 38.77
      }) as any,
      useMapWidgetIds: ['external-map'] as unknown as ImmutableArray<string>
    })
    runtimeConfigs.length = 0
    const { container, unmount } = render(<Widget widgetId="audiom-bundled" />)
    expect(container.querySelector('iframe')).toBeNull()
    expect(container.querySelector('button')).toBeNull()
    const map = container.querySelector('#audiom-esri-map')
    expect(map).not.toBeNull()
    await React.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(map!.getAttribute('data-map-mounted')).toBe('true')
    expect(map!.getAttribute('tabindex')).toBe('0')
    // The runtime mounts its viewer in the overlay over the map, opening at the configured centre.
    expect(runtimeConfigs).toHaveLength(1)
    expect(runtimeConfigs[0].container.classList.contains('audiom-runtime-overlay')).toBe(true)
    expect(runtimeConfigs[0].start).toEqual([-77.45, 38.77])
    // The map controls drive the Esri view once it exists.
    expect(container.querySelector('button[aria-label="Zoom in"]')).not.toBeNull()
    expect(container.querySelector('button[aria-label="Recenter map on avatar"]')).not.toBeNull()
    // Once the runtime's viewer has mounted, the controls sit in its map
    // region, below its header and beside its menu, not over them.
    const region = document.createElement('div')
    region.id = 'audiom-bundled-visual-map'
    region.getBoundingClientRect = () => ({ left: 1, top: 151, right: 399, bottom: 540 }) as DOMRect
    await React.act(async () => {
      runtimeConfigs[0].container.appendChild(region)
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(region.querySelector('button[aria-label="Zoom in"]')).not.toBeNull()
    // The Esri view's centre is the map region the viewer leaves uncovered...
    expect(views[0].padding).toEqual({ top: 151, right: 1, bottom: 260, left: 1 })
    // ...less the legend once it mounts there.
    const legend = document.createElement('div')
    legend.setAttribute('data-audiom-legend', '')
    legend.getBoundingClientRect = () => ({ left: 9, top: 159, right: 233, bottom: 431 }) as DOMRect
    await React.act(async () => {
      region.appendChild(legend)
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(views[0].padding).toEqual({ top: 151, right: 1, bottom: 260, left: 233 })
    expect(resized.length).toBeGreaterThan(0)
    expect(publishedMapViews).toEqual([expect.objectContaining({
      mapWidgetId: 'audiom-bundled',
      isActive: true,
      isEnablePopup: false
    })])
    unmount()
    expect(created.length).toBe(1)
    expect((created[0].map as { properties: { portalItem?: { id: string } } }).properties.portalItem?.id).toBe('item-1')
    expect((created[0] as { center?: [number, number] }).center).toEqual([-77.45, 38.77])
    setMapModuleLoader(null)
    delete (globalThis as any).ResizeObserver
  })

  it('does not reload the point module or reinstall view watches while idle', async () => {
    let pointLoads = 0
    const watched: string[] = []
    setMapModuleLoader(async (modules) => {
      if (modules[0] === 'esri/Graphic') {
        pointLoads += 1
        // A restarting effect would import again on every flush. Stop that
        // chain so the assertion can fail instead of hanging the test.
        if (pointLoads > 4) return new Promise(() => { /* leave the restart pending so the test can fail */ })
        return [
          class Graphic {},
          class Point { constructor (public props: unknown) {} }
        ]
      }
      if (modules[0] === 'esri/layers/GraphicsLayer') {
        return [class GraphicsLayer { constructor (public properties: unknown) {} }]
      }
      return [
        class Map { constructor (public properties: unknown) {} },
        class MapView {
          constructor (properties: { container: HTMLElement }) {
            properties.container.dataset.mapMounted = 'true'
          }
          toScreen () { return { x: 40, y: 50 } }
          watch (name: string) {
            watched.push(name)
            return { remove () {} }
          }
          on () { return { remove () {} } }
          destroy () {}
        }
      ]
    })
    const Widget = wrapWidget(_Widget, {
      config: makeImmutableConfig({
        runtimeLocation: RuntimeLocation.Bundled,
        mapItemId: 'item-idle',
        centerLongitude: -77.45,
        centerLatitude: 38.77
      }) as any
    })
    const { container, unmount } = render(<Widget widgetId="audiom-idle" />)
    for (let flush = 0; flush < 6; flush += 1) {
      await React.act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0))
      })
    }
    expect(container.querySelector('button')).not.toBeNull()
    expect(pointLoads).toBe(1)
    // Each property once: the placement's view frame, and the map controls' zoom, rotation and camera.
    expect([...watched].sort()).toEqual(['camera', 'extent', 'rotation', 'size', 'stationary', 'zoom'])
    unmount()
    setMapModuleLoader(null)
  })

  it('does not mount a newly selected map at the previous center, then moves to the new viewpoint', async () => {
    const created: Array<{ center?: [number, number], zoom?: number }> = []
    const goTo = jest.fn(() => Promise.resolve())
    setMapModuleLoader(async (modules) => {
      if (modules[0] === 'esri/layers/GraphicsLayer') {
        return [class GraphicsLayer {
          constructor (public properties: unknown) {}
          removeAll () {}
          add () {}
        }]
      }
      return [
        class Map { constructor (public properties: unknown) {} },
        class MapView {
          goTo = goTo
          constructor (properties: { container: HTMLElement, center?: [number, number], zoom?: number }) {
            created.push(properties)
            properties.container.dataset.mapMounted = 'true'
          }
          destroy () {}
        }
      ]
    })
    const Widget = wrapWidget(_Widget, {
      config: makeImmutableConfig({
        runtimeLocation: RuntimeLocation.Bundled,
        mapItemId: 'item-2',
        viewpointItemId: '',
        centerLongitude: -77.45,
        centerLatitude: 38.77,
        zoom: 12
      }) as any
    })
    const view = render(<Widget widgetId="audiom-switch-map" />)
    await React.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(created).toHaveLength(1)
    expect(created[0].center).toBeUndefined()
    expect(created[0].zoom).toBeUndefined()
    expect(goTo).not.toHaveBeenCalled()

    view.rerender(<Widget
      widgetId="audiom-switch-map"
      config={makeImmutableConfig({
        runtimeLocation: RuntimeLocation.Bundled,
        mapItemId: 'item-2',
        viewpointItemId: 'item-2',
        centerLongitude: -120.5,
        centerLatitude: 45.2,
        zoom: 8
      }) as any}
    />)
    await React.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(created).toHaveLength(1)
    expect(goTo).toHaveBeenCalledWith(expect.objectContaining({
      center: [-120.5, 45.2],
      zoom: 8
    }))
    view.unmount()
    setMapModuleLoader(null)
  })

  it('loads a bundled web map from the data source portal, not the app portal', async () => {
    const created: Array<{ map: { properties: { portalItem?: { id: string, portal?: { url?: string } } } } }> = []
    setMapModuleLoader(async (modules) => {
      if (modules[0] === 'esri/layers/GraphicsLayer') {
        return [class GraphicsLayer {
          constructor (public properties: unknown) {}
          removeAll () {}
          add () {}
        }]
      }
      class Portal {
        url: string
        loaded = false
        constructor (properties: { url: string }) { this.url = properties.url }
        async load () { this.loaded = true }
      }
      class PortalItem {
        id: string
        portal: { url?: string }
        constructor (properties: { id: string, portal: { url?: string } }) {
          this.id = properties.id
          this.portal = properties.portal
        }
      }
      return [
        class Map { constructor (public properties: unknown) {} },
        class MapView {
          constructor (properties: { container: HTMLElement, map: { properties: { portalItem?: { id: string, portal?: { url?: string } } } } }) {
            created.push(properties)
            properties.container.dataset.mapMounted = 'true'
          }
          destroy () {}
        },
        Portal,
        PortalItem
      ]
    })

    const Widget = wrapWidget(_Widget, {
      config: makeImmutableConfig({
        runtimeLocation: RuntimeLocation.Bundled,
        mapItemId: 'item-1',
        centerLongitude: -77.45,
        centerLatitude: 38.77
      }) as any,
      useDataSources: [{ dataSourceId: 'dataSource_2', mainDataSourceId: 'dataSource_2' }] as any
    })
    const store = getAppStore() as unknown as { getState: () => unknown, dispatch: () => void }
    const state = store.getState() as { appConfig?: { dataSources?: Record<string, unknown> } }
    const previous = state.appConfig
    state.appConfig = {
      ...previous,
      dataSources: {
        dataSource_2: {
          itemId: 'item-1',
          portalUrl: 'https://data.example.com'
        }
      }
    }
    const { container, unmount } = render(<Widget widgetId="audiom-portal" />)
    await new Promise((resolve) => setTimeout(resolve, 0))
    const item = created[0]?.map.properties.portalItem
    expect(item?.id).toBe('item-1')
    expect(item?.portal?.url).toBe('https://data.example.com')
    expect(container.querySelector('#audiom-esri-map')!.getAttribute('data-map-mounted')).toBe('true')
    unmount()
    state.appConfig = previous
    setMapModuleLoader(null)
  })

  it('appends visual base layer position as JSON, not "[object Object]"', async () => {
    const Widget = wrapWidget(_Widget, {
      config: makeImmutableConfig({
        visualBaseLayers: [{
          url: 'https://x/img.png',
          position: '[[-1,1],[1,1],[1,-1],[-1,-1]]'
        }]
      }) as any
    })
    const { container } = render(<Widget widgetId="audiom-position" />)
    const iframe = await waitFor(() => {
      const node = container.querySelector('iframe')
      expect(node).not.toBeNull()
      return node!
    })
    const src = iframe.getAttribute('src')!
    expect(src).toContain('visualbaselayerposition0=')
    expect(src).toContain(encodeURIComponent('[[-1,1],[1,1],[1,-1],[-1,-1]]'))
    expect(src).not.toContain('[object Object]')
    expect(src).not.toContain(encodeURIComponent('[object Object]'))
  })

  it('encodes user-supplied title in the iframe src (no script tag injection)', async () => {
    const Widget = wrapWidget(_Widget, {
      config: makeImmutableConfig({ title: '<script>alert(1)</script>' }) as any
    })
    const { container } = render(<Widget widgetId="audiom-8" />)
    const iframe = await waitFor(() => {
      const node = container.querySelector('iframe')
      expect(node).not.toBeNull()
      return node!
    })
    const src = iframe.getAttribute('src')!
    expect(src).not.toContain('<script>')
  })

  it('sends the host experience on the iframe when the app id is an item id', () => {
    const itemId = 'cbd2f9848c4849c89dae5fcb6a31dc45'
    const experienceUrl = `https://experience.arcgis.com/experience/${itemId}`
    const store = getAppStore() as unknown as { getState: () => { appId?: string | null } }
    const state = store.getState()
    const previous = state.appId
    state.appId = itemId
    try {
      const Widget = wrapWidget(_Widget, { config: makeImmutableConfig() as any })
      const { container } = render(<Widget widgetId="audiom-experience" />)
      const src = container.querySelector('iframe')!.getAttribute('src')!
      expect(src).toContain(`experience=${encodeURIComponent(experienceUrl)}`)
    } finally {
      state.appId = previous
    }
  })

  it('omits experience when the app id is a Developer Edition number', () => {
    const store = getAppStore() as unknown as { getState: () => { appId?: string | null } }
    const state = store.getState()
    const previous = state.appId
    state.appId = '1'
    try {
      const Widget = wrapWidget(_Widget, { config: makeImmutableConfig() as any })
      const { container } = render(<Widget widgetId="audiom-dev-edition" />)
      const src = container.querySelector('iframe')!.getAttribute('src')!
      expect(src).not.toContain('experience=')
    } finally {
      state.appId = previous
    }
  })

  it('still draws no iframe in bundled mode when the app id is an item id', () => {
    const store = getAppStore() as unknown as { getState: () => { appId?: string | null } }
    const state = store.getState()
    const previous = state.appId
    state.appId = 'cbd2f9848c4849c89dae5fcb6a31dc45'
    try {
      const Widget = wrapWidget(_Widget, {
        config: makeImmutableConfig({
          runtimeLocation: RuntimeLocation.Bundled,
          mapItemId: ''
        }) as any
      })
      const { container } = render(<Widget widgetId="audiom-bundled-experience" />)
      expect(container.querySelector('iframe')).toBeNull()
    } finally {
      state.appId = previous
    }
  })
})

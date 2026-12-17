const { createRequire } = require('node:module')
const { join } = require('node:path')
const { test, expect } = createRequire(join(__dirname, '../../Audiom-Front-End/package.json'))('@playwright/test')
const { ORIGIN, APP_ID, HEATMAP_APP_ID } = require('./experience.cjs')

const liveUrl = `${ORIGIN}/experience/${APP_ID}/`
const heatmapUrl = `${ORIGIN}/experience/${HEATMAP_APP_ID}/`
const LEVELS_SOURCE = '19c06d1cbaf-layer-5'
const UNITS_SOURCE = '19c06d1cbaf-layer-6'

/** The runtime's keyboard control: the avatar button in its map region. */
function audioMap (page) {
  return page.locator('[id$="-map-button-container"] button')
}

/** The runtime's line of position and heading, e.g. "Coordinates (x, y): -117.194688, 34.056699; Orientation (degrees): 0". */
async function avatarLine (page) {
  const text = await page.locator('p').filter({ hasText: 'Coordinates (x, y)' }).textContent()
  const match = /:\s*(-?[\d.]+),\s*(-?[\d.]+);.*:\s*(-?[\d.]+)\s*$/.exec(text || '')
  if (!match) throw new Error(`no avatar line in "${text}"`)
  return { x: Number(match[1]), y: Number(match[2]), heading: Number(match[3]) }
}

/** The Esri view and its feature layers, read from Experience Builder's map view manager. */
async function esriView (page) {
  return page.evaluate(() => {
    const manager = window._mapViewManager
    const view = manager.getJimuMapViewById(manager.getAllJimuMapViewIds()[0]).view
    const layers = {}
    for (const layer of view.map.allLayers.toArray()) {
      if (layer.type === 'feature') layers[layer.id] = layer.visible
    }
    return { x: view.center.longitude, y: view.center.latitude, zoom: view.zoom, layers }
  })
}

function speechLog (page) {
  return page.getByRole('complementary', { name: 'Message history' })
}

async function openSpeechLog (page) {
  const toggle = page.getByRole('button', { name: 'Message history' })
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
  await expect(speechLog(page)).toBeVisible()
}

/** Press a key on the audio map control, where the runtime's keymap listens. */
async function pressOnMap (page, key) {
  await audioMap(page).focus()
  await page.keyboard.press(key)
}

async function openMainMenu (page) {
  const toggle = page.getByRole('button', { name: /^(Show|Hide) Menus$/ })
  if ((await toggle.textContent()).trim() === 'Show Menus') await toggle.click()
  // A submenu has a Back button, or a Back item (Map display options).
  const sidebar = page.getByRole('complementary', { name: 'Sidebar' })
  const back = sidebar.getByRole('button', { name: 'Back' }).or(sidebar.getByRole('menuitem', { name: 'Back' }))
  while (await back.count()) await back.first().click()
  await expect(page.getByRole('menuitem', { name: 'Layers', exact: true })).toBeVisible()
}

async function openLegendSection (page, id) {
  const toggle = page.locator(`#legend-toggle-${id}`)
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
}

test.describe.serial('bundled widget live window', () => {
  let page

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 800 } })
    page = await context.newPage()
    await page.goto(liveUrl, { waitUntil: 'domcontentloaded' })
    await expect(page.locator('#audiom-esri-map')).toBeVisible()
    await expect(page.getByRole('status').filter({ hasText: /layers\)\. ready$/ })).toHaveCount(1)
    // Experience Builder warns that the fixture names a newer version; the banner covers the header.
    const versionAlert = page.getByRole('alert').filter({ hasText: 'higher version' })
    if (await versionAlert.count()) await versionAlert.getByRole('button', { name: 'Close' }).click()
    await expect(page.locator('iframe[name="audiom"]')).toHaveCount(0)
    await expect(page.getByText('This item is not published.')).toHaveCount(0)
    expect(page.url()).not.toContain('draft=true')
  })

  test.afterAll(async () => {
    await page.context().close()
  })

  test('mounts the runtime viewer over the Esri map, not an embed iframe', async () => {
    await expect(page.getByRole('status').first()).toHaveText('Using the existing map (5 layers). ready')
    await expect(page.getByRole('button', { name: 'Audiom navigation indicator' })).toBeVisible()
    const header = page.getByRole('region', { name: 'Audio Map' })
    for (const name of ['Enable sounds and skip to map', 'Instructions', 'Enable Global Sounds', 'Message history', 'Switch to dark mode']) {
      await expect(header.getByRole('button', { name, exact: true })).toBeVisible()
    }
    for (const name of ['Zoom in', 'Zoom out', 'Reset bearing to north', 'Enter fullscreen', 'Recenter map on avatar']) {
      await expect(page.getByRole('button', { name })).toBeVisible()
    }
    await expect(page.getByRole('button', { name: 'Hide Menus' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Powered by Audiom' })).toHaveAttribute('href', 'https://audiom.net')
    const line = await avatarLine(page)
    expect(line.x).toBeCloseTo(-117.1947, 3)
    expect(line.y).toBeCloseTo(34.0567, 3)
  })

  test('the theme toggle switches the viewer theme and can switch back', async () => {
    const themed = page.locator('[data-theme]').first()
    await expect(themed).toHaveAttribute('data-theme', 'light')
    await page.getByRole('button', { name: 'Switch to dark mode' }).click()
    await expect(themed).toHaveAttribute('data-theme', 'dark')
    await page.getByRole('button', { name: 'Switch to light mode' }).click()
    await expect(themed).toHaveAttribute('data-theme', 'light')
  })

  test('in dark theme the map control icons are light and unfiltered', async () => {
    await page.getByRole('button', { name: 'Switch to dark mode' }).click()
    try {
      for (const name of ['Zoom in', 'Zoom out', 'Reset bearing to north', 'Enter fullscreen']) {
        const icon = page.getByRole('button', { name }).locator('span')
        const look = await icon.evaluate((node) => {
          const style = getComputedStyle(node)
          return { filter: style.filter, color: style.backgroundColor, image: style.backgroundImage }
        })
        expect(look.filter, name).toBe('none')
        if (name === 'Reset bearing to north') {
          // The compass is a two-tone image; the dark one draws its north arrow in #eef2f6.
          expect(look.image, name).toContain('eef2f6')
        } else {
          const [r, g, b] = look.color.match(/\d+/g).map(Number)
          expect(0.2126 * r + 0.7152 * g + 0.0722 * b, `${name} ${look.color}`).toBeGreaterThan(180)
        }
      }
    } finally {
      await page.getByRole('button', { name: 'Switch to light mode' }).click()
    }
  })

  test('enable sounds focuses the audio map and the mute button toggles', async () => {
    // A real mouse click: the runtime's invisible skip link must not take it.
    await page.getByRole('button', { name: 'Enable sounds and skip to map' }).click()
    await expect(audioMap(page)).toBeFocused()
    await expect(audioMap(page)).toHaveText('Audio map is on')
    await page.getByRole('button', { name: 'Mute Global Sounds' }).click()
    await expect(page.getByRole('button', { name: 'Enable Global Sounds' })).toBeVisible()
    await page.getByRole('button', { name: 'Enable Global Sounds' }).click()
    await expect(page.getByRole('button', { name: 'Mute Global Sounds' })).toBeVisible()
  })

  test('each arrow moves the avatar one step, and the Esri map follows', async () => {
    const steps = [['ArrowUp', 'y', 1], ['ArrowRight', 'x', 1], ['ArrowDown', 'y', -1], ['ArrowLeft', 'x', -1]]
    for (const [key, axis, sign] of steps) {
      const before = await avatarLine(page)
      const viewBefore = await esriView(page)
      await pressOnMap(page, key)
      await expect.poll(async () => sign * ((await avatarLine(page))[axis] - before[axis])).toBeGreaterThan(0.000005)
      const moved = Math.abs((await avatarLine(page))[axis] - before[axis])
      // One step is a metre: about 0.00001 degrees here.
      expect(moved).toBeLessThan(0.00005)
      await expect.poll(async () => sign * ((await esriView(page))[axis] - viewBefore[axis])).toBeGreaterThan(0)
    }
  })

  test('shift arrow turns and does not step', async () => {
    const before = await avatarLine(page)
    await pressOnMap(page, 'Shift+ArrowRight')
    await expect.poll(async () => (await avatarLine(page)).heading).not.toBe(before.heading)
    const after = await avatarLine(page)
    expect(after.x).toBe(before.x)
    expect(after.y).toBe(before.y)
    await openSpeechLog(page)
    await expect(speechLog(page)).toContainText('degrees')
  })

  test('walking names the rooms in the speech log', async () => {
    await openSpeechLog(page)
    await expect(speechLog(page)).toContainText(/L1 \w+.*Level 1/)
  })

  test('the main menu lists the commands the runtime implements', async () => {
    await openMainMenu(page)
    await expect(page.getByRole('complementary', { name: 'Sidebar' })).toBeVisible()
    const names = ['Layers', 'Levels', 'Language', 'Settings', 'Scan', 'Grid View', 'Export map', 'Learn Sounds', 'Map display options']
    for (const name of names) {
      await expect(page.getByRole('menuitem', { name, exact: true })).toHaveCount(1)
    }
    await expect(page.getByRole('menuitem', { name: /Configure Audiom/ })).toHaveCount(1)
  })

  test('language, learn sounds, and settings open and go back', async () => {
    const sidebar = page.getByRole('complementary', { name: 'Sidebar' })
    await openMainMenu(page)
    await page.getByRole('menuitem', { name: 'Language', exact: true }).click()
    await expect(page.getByRole('menuitem', { name: 'English' })).toBeVisible()
    await sidebar.getByRole('button', { name: 'Back' }).click()

    await page.getByRole('menuitem', { name: 'Learn Sounds' }).click()
    await expect(page.getByRole('menuitem', { name: 'UI Sounds' })).toBeVisible()
    await sidebar.getByRole('button', { name: 'Back' }).click()

    await page.getByRole('menuitem', { name: 'Settings', exact: true }).click()
    await expect(sidebar.getByRole('heading', { name: 'Audio Settings' })).toBeVisible()
    await sidebar.getByRole('button', { name: 'Back' }).click()
    await expect(page.getByRole('menuitem', { name: 'Layers', exact: true })).toBeVisible()
  })

  test('map display options render', async () => {
    await openMainMenu(page)
    await page.getByRole('menuitem', { name: 'Map display options' }).click()
    await expect(page.getByText('The menu failed to render')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Screen layout' })).toBeVisible()
    await openMainMenu(page)
  })

  test('the Layers and Levels menu items open their legend sections', async () => {
    await openMainMenu(page)
    await page.getByRole('menuitem', { name: 'Layers', exact: true }).click()
    await expect(page.locator('#legend-toggle-sources')).toHaveAttribute('aria-expanded', 'true')
    await openMainMenu(page)
    await page.getByRole('menuitem', { name: 'Levels', exact: true }).click()
    await expect(page.locator('#legend-toggle-levels')).toHaveAttribute('aria-expanded', 'true')
  })

  test('wired keys speak or open the controls they own', async () => {
    await openSpeechLog(page)
    await pressOnMap(page, 't')
    await expect(speechLog(page)).toContainText('No data to display')
    await pressOnMap(page, 'g')
    await expect(speechLog(page)).toContainText('Grid mode')
    await pressOnMap(page, 'p')
    await expect(speechLog(page)).toContainText(/Playing ambient sounds|Stopping Ambient sounds/)
    await pressOnMap(page, 'Shift+R')
    await expect(speechLog(page)).toContainText('You are not on a route.')

    await pressOnMap(page, 'h')
    const help = page.getByRole('dialog', { name: 'Tutorial and Keyboard Help' })
    await expect(help).toBeVisible()
    await help.getByRole('button', { name: 'Close' }).click()
    await expect(help).toBeHidden()

    await pressOnMap(page, 'm')
    await expect(page.getByRole('menuitem', { name: 'Filter objects' })).toBeVisible()
    await page.keyboard.press('Escape')
  })

  test('y opens Data Sources after the section is collapsed', async () => {
    const sources = page.locator('#legend-toggle-sources')
    if ((await sources.getAttribute('aria-expanded')) === 'true') await sources.click()
    await expect(sources).toHaveAttribute('aria-expanded', 'false')
    await pressOnMap(page, 'y')
    await expect(sources).toHaveAttribute('aria-expanded', 'true')
    await expect(speechLog(page)).not.toContainText('Map has one data source only.')
  })

  test('opening and closing legend sections does not move the Esri map', async () => {
    // The view padding follows the legend's size through a ResizeObserver,
    // which runs before the next frame: read after two frames.
    const centre = () => page.evaluate(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const manager = window._mapViewManager
      const view = manager.getJimuMapViewById(manager.getAllJimuMapViewIds()[0]).view
      const point = view.toScreen(view.center)
      return `${Math.round(point.x)},${Math.round(point.y)}`
    })
    const start = await centre()
    for (const id of ['sources', 'levels']) {
      const toggle = page.locator(`#legend-toggle-${id}`)
      for (const expanded of ['true', 'false']) {
        if ((await toggle.getAttribute('aria-expanded')) !== expanded) await toggle.click()
        await expect(toggle).toHaveAttribute('aria-expanded', expanded)
        expect(await centre(), `${id} ${expanded}`).toBe(start)
      }
    }
  })

  test('the recenter icon sits in the middle of its button', async () => {
    const offset = await page.getByRole('button', { name: 'Recenter map on avatar' }).evaluate((button) => {
      const box = button.getBoundingClientRect()
      const icon = button.querySelector('svg').getBoundingClientRect()
      return Math.round(Math.hypot(icon.x + icon.width / 2 - (box.x + box.width / 2), icon.y + icon.height / 2 - (box.y + box.height / 2)))
    })
    expect(offset).toBeLessThan(2)
  })

  test('the layer toggle hides Units on the Esri map and can show them again', async () => {
    await openLegendSection(page, 'sources')
    const units = page.locator(`[data-source-name="${UNITS_SOURCE}"]`)
    await expect(units).toBeVisible()
    await expect(units).toHaveAttribute('aria-checked', 'true')
    await units.click()
    await expect(units).toHaveAttribute('aria-checked', 'false')
    await expect.poll(async () => (await esriView(page)).layers[UNITS_SOURCE]).toBe(false)
    await units.click()
    await expect(units).toHaveAttribute('aria-checked', 'true')
    await expect.poll(async () => (await esriView(page)).layers[UNITS_SOURCE]).toBe(true)
  })

  test('hiding Levels does not remove the floor list', async () => {
    await openLegendSection(page, 'sources')
    const levels = page.locator(`[data-source-name="${LEVELS_SOURCE}"]`)
    await expect(levels).toHaveAttribute('aria-checked', 'true')
    await levels.click()
    await expect(levels).toHaveAttribute('aria-checked', 'false')
    await openLegendSection(page, 'levels')
    await expect(page.getByRole('radiogroup', { name: 'Levels' }).getByRole('radio')).toHaveCount(3)
    await openLegendSection(page, 'sources')
    await levels.click()
    await expect(levels).toHaveAttribute('aria-checked', 'true')
  })

  test('selecting another floor checks that floor and clears the previous one', async () => {
    await openLegendSection(page, 'levels')
    const group = page.getByRole('radiogroup', { name: 'Levels' })
    await expect(group.getByRole('radio', { name: 'Level 1' })).toBeChecked()
    await group.getByText('Level 2', { exact: true }).click()
    await expect(group.getByRole('radio', { name: 'Level 2' })).toBeChecked()
    await expect(group.getByRole('radio', { name: 'Level 1' })).not.toBeChecked()
    await group.getByText('Level 1', { exact: true }).click()
    await expect(group.getByRole('radio', { name: 'Level 1' })).toBeChecked()
  })

  test('the floor key focuses a level', async () => {
    const levels = page.locator('#legend-toggle-levels')
    if ((await levels.getAttribute('aria-expanded')) === 'true') await levels.click()
    await pressOnMap(page, 'l')
    await expect(levels).toHaveAttribute('aria-expanded', 'true')
    await expect(page.getByRole('radiogroup', { name: 'Levels' }).getByRole('radio', { name: 'Level 1' })).toBeFocused()
  })

  test('step size, briefing, sonar, road following, and encounter volume speak', async () => {
    await openSpeechLog(page)
    await pressOnMap(page, '=')
    await expect(speechLog(page)).toContainText('each step')
    await pressOnMap(page, 'i')
    await expect(speechLog(page)).toContainText('Indoor map')
    await pressOnMap(page, 'Shift+E')
    await expect(speechLog(page)).toContainText('Sonar is now enabled')
    await pressOnMap(page, 'Shift+F')
    await expect(speechLog(page)).toContainText('No followable road')
    await pressOnMap(page, 'j')
    await expect(speechLog(page)).toContainText('Encounter volume')
  })

  test('coordinate and heading dialogs open from the keyboard', async () => {
    await pressOnMap(page, 'Shift+G')
    const goTo = page.getByRole('dialog', { name: 'Go To' })
    await expect(goTo).toBeVisible()
    await goTo.getByRole('button', { name: 'Close' }).click()
    await expect(goTo).toBeHidden()
    await pressOnMap(page, 'Shift+O')
    const heading = page.getByRole('dialog', { name: 'Set Orientation' })
    await expect(heading).toBeVisible()
    await expect(heading.getByRole('spinbutton', { name: 'Orientation (degrees)' })).toBeVisible()
    await heading.getByRole('button', { name: 'Close' }).click()
    await expect(heading).toBeHidden()
  })

  test('the Go To dialog\'s disabled buttons have no gradient', async () => {
    await pressOnMap(page, 'Shift+G')
    const goTo = page.getByRole('dialog', { name: 'Go To' })
    await expect(goTo).toBeVisible()
    try {
      // The dialog's content loads on first open; Go is disabled until a place is chosen.
      await expect(goTo.getByRole('button', { name: 'Go', exact: true })).toBeDisabled()
      const disabled = await goTo.locator('button:disabled').evaluateAll((buttons) =>
        buttons.map((button) => ({ name: button.textContent.trim(), image: getComputedStyle(button).backgroundImage })))
      expect(disabled.length).toBeGreaterThan(0)
      for (const button of disabled) expect(button.image, button.name).toBe('none')
    } finally {
      await goTo.getByRole('button', { name: 'Close' }).click()
      await expect(goTo).toBeHidden()
    }
  })

  test('the runtime\'s text is 16px and its footer has a surface over the Esri map', async () => {
    await openMainMenu(page)
    const fontSize = await page.getByRole('menuitem', { name: 'Layers', exact: true }).evaluate((node) => getComputedStyle(node).fontSize)
    expect(fontSize).toBe('16px')
    const footer = await page.getByRole('link', { name: 'Powered by Audiom' }).evaluate((node) => {
      // The first painted box from the link up to the viewer, which the widget keeps clear.
      for (let box = node; box && !box.hasAttribute('data-audiom-viewer'); box = box.parentElement) {
        const background = getComputedStyle(box).backgroundColor
        if (background !== 'rgba(0, 0, 0, 0)' && background !== 'transparent') return background
      }
      return 'transparent'
    })
    expect(footer).not.toBe('transparent')
  })

  test('the mouse pans and zooms the Esri map through the runtime overlay', async () => {
    const box = await page.locator('#audiom-esri-map').boundingBox()
    // Below the legend and left of the map buttons, over the map itself.
    const startX = box.x + box.width * 0.45
    const startY = box.y + box.height * 0.75
    const before = await esriView(page)
    await page.mouse.move(startX, startY)
    await page.mouse.down()
    await page.mouse.move(startX + 80, startY + 60, { steps: 10 })
    await page.mouse.up()
    await expect.poll(async () => (await esriView(page)).x).toBeLessThan(before.x)
    await page.mouse.wheel(0, -400)
    await expect.poll(async () => (await esriView(page)).zoom).toBeGreaterThan(before.zoom)
  })
})

for (const viewport of [{ width: 400, height: 800 }, { width: 800, height: 700 }]) {
  test(`at ${viewport.width}x${viewport.height} the avatar is not under the runtime's legend or menu`, async ({ browser }) => {
    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport })
    const page = await context.newPage()
    try {
      await page.goto(liveUrl, { waitUntil: 'domcontentloaded' })
      await expect(page.getByRole('status').filter({ hasText: /layers\)\. ready$/ })).toHaveCount(1)
      const versionAlert = page.getByRole('alert').filter({ hasText: 'higher version' })
      if (await versionAlert.count()) await versionAlert.getByRole('button', { name: 'Close' }).click()
      const indicator = page.getByRole('button', { name: 'Audiom navigation indicator' })
      await expect(indicator).toBeVisible()
      // A step recentres the Esri map on the avatar.
      await pressOnMap(page, 'ArrowUp')
      await expect.poll(async () => indicator.evaluate((node) => {
        const box = node.getBoundingClientRect()
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
        return hit === node || node.contains(hit) ? 'indicator' : (hit?.outerHTML || '').slice(0, 120)
      })).toBe('indicator')
      // Not merely uncovered at its edge: centred in the part of the runtime's
      // map region right of its legend.
      await expect.poll(async () => indicator.evaluate((node) => {
        const box = node.getBoundingClientRect()
        const region = document.querySelector('[id$="-visual-map"]').getBoundingClientRect()
        const legend = document.querySelector('[data-audiom-legend]').getBoundingClientRect()
        const free = { left: legend.right, top: region.top, right: region.right, bottom: region.bottom }
        const dx = box.x + box.width / 2 - (free.left + free.right) / 2
        const dy = box.y + box.height / 2 - (free.top + free.bottom) / 2
        return Math.round(Math.hypot(dx, dy))
      })).toBeLessThan(4)
    } finally {
      await context.close()
    }
  })
}

for (const viewport of [{ width: 1280, height: 800 }, { width: 400, height: 800 }]) {
test(`at ${viewport.width}x${viewport.height} a step shows the map subtitles over the Esri map`, async ({ browser }) => {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport })
  const page = await context.newPage()
  try {
    await page.goto(liveUrl, { waitUntil: 'domcontentloaded' })
    await expect(page.getByRole('status').filter({ hasText: /layers\)\. ready$/ })).toHaveCount(1)
    const versionAlert = page.getByRole('alert').filter({ hasText: 'higher version' })
    if (await versionAlert.count()) await versionAlert.getByRole('button', { name: 'Close' }).click()
    await expect(page.getByRole('button', { name: 'Audiom navigation indicator' })).toBeVisible()
    await pressOnMap(page, 'ArrowUp')
    const caption = page.getByRole('region', { name: 'Map subtitles' })
    await expect(caption).toHaveCount(1)
    await expect.poll(async () => {
      const box = await caption.boundingBox()
      return box ? Math.min(box.width, box.height) : 0
    }).toBeGreaterThan(20)
    const look = await caption.evaluate((node) => {
      const layer = node.closest('[data-map-subtitles]')
      return { clip: getComputedStyle(layer).clipPath, text: node.textContent }
    })
    expect(look.clip).toBe('none')
    expect(look.text).not.toBe('')
    // As on the website, a caption that does not scroll lets drags and clicks
    // through to the map; the runtime gives its text pointer events only to scroll.
    const text = await caption.evaluate((node) => {
      const box = node.querySelector('[tabindex]')
      return { scrollable: box.dataset.scrollable === 'true', events: getComputedStyle(box).pointerEvents }
    })
    if (!text.scrollable) expect(text.events).toBe('none')
    // Paused, the caption stays up while it is measured.
    await caption.getByRole('button', { name: 'Pause subtitles' }).click()
    const box = await caption.boundingBox()
    const map = await page.locator('#audiom-esri-map').boundingBox()
    expect(box.x).toBeGreaterThanOrEqual(map.x)
    expect(box.y).toBeGreaterThanOrEqual(map.y)
    expect(box.x + box.width).toBeLessThanOrEqual(map.x + map.width)
    expect(box.y + box.height).toBeLessThanOrEqual(map.y + map.height)
    // Wide enough to read, also on a narrow widget.
    expect(box.width).toBeGreaterThan(200)
  } finally {
    await context.close()
  }
})
}

test('a sound pack that failed while the map opened loads on sound-on, and the error leaves the status', async ({ browser }) => {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  // The sound pack manifests are on the asset host; Experience Builder's own
  // manifests are on its origin and still load.
  const soundManifest = (url) => url.pathname.endsWith('/manifest.json') && url.origin !== ORIGIN
  await page.route(soundManifest, (route) => route.abort())
  try {
    await page.goto(liveUrl, { waitUntil: 'domcontentloaded' })
    await expect(page.getByRole('status').first()).toHaveText('Audiom could not load audio. ready')
    await expect(page.getByRole('button', { name: 'Audiom navigation indicator' })).toBeVisible()
    await page.unroute(soundManifest)
    await page.getByRole('button', { name: 'Enable sounds and skip to map' }).focus()
    await page.keyboard.press('Enter')
    await expect(audioMap(page)).toHaveText('Audio map is on')
    await expect(page.getByRole('status').first()).toHaveText('Using the existing map (5 layers). ready')
  } finally {
    await context.close()
  }
})

test('a heatmap map offers the census statistics, not the tract geometry columns', async ({ browser }) => {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  try {
    await page.goto(heatmapUrl, { waitUntil: 'domcontentloaded' })
    await expect(page.locator('#audiom-esri-map')).toBeVisible()
    await expect(page.getByRole('status').filter({ hasText: /\. ready$/ })).toHaveCount(1)
    const versionAlert = page.getByRole('alert').filter({ hasText: 'higher version' })
    if (await versionAlert.count()) await versionAlert.getByRole('button', { name: 'Close' }).click()

    await page.getByRole('button', { name: 'Enable sounds and skip to map' }).focus()
    await page.keyboard.press('Enter')
    await expect(audioMap(page)).toHaveText('Audio map is on')

    // The avatar starts in Census Tract 405; a step north stays inside it.
    const before = await avatarLine(page)
    await pressOnMap(page, 'ArrowUp')
    await expect.poll(async () => (await avatarLine(page)).y).toBeGreaterThan(before.y)
    await openSpeechLog(page)
    await expect(speechLog(page)).toContainText('Census Tract 405')

    // The heatmap legend holds the Statistic select.
    await expect(page.locator('#legend-toggle-legend')).toBeVisible()
    await openLegendSection(page, 'legend')
    const statistic = page.getByRole('combobox', { name: 'Statistic' })
    await expect(statistic).toBeVisible()
    const fields = await statistic.locator('option').evaluateAll((options) => options.map((option) => option.value))
    expect(fields).toContain('B03002_001E')
    expect(fields).toContain('B03002_calc_pctNHOPIE')
    // GEOID is a string identifier, and tract geometry measures are not statistics.
    expect(fields).not.toContain('GEOID')
    expect(fields).not.toContain('Shape__Area')
    expect(fields).not.toContain('Shape__Length')
  } finally {
    await context.close()
  }
})

test('a heatmap legend opens the data table of its tracts', async ({ browser }) => {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  try {
    await page.goto(heatmapUrl, { waitUntil: 'domcontentloaded' })
    await expect(page.getByRole('status').filter({ hasText: /\. ready$/ })).toHaveCount(1)
    const versionAlert = page.getByRole('alert').filter({ hasText: 'higher version' })
    if (await versionAlert.count()) await versionAlert.getByRole('button', { name: 'Close' }).click()
    await openLegendSection(page, 'legend')
    await page.getByRole('button', { name: 'Open data table' }).click()
    const table = page.getByRole('dialog', { name: 'Data Overview' })
    await expect(table).toBeVisible()
    // The grid renders only the rows in view, so any tract row shows the table holds the tracts.
    await expect(table.getByRole('row').filter({ hasText: /^Census Tract / })).not.toHaveCount(0)
  } finally {
    await context.close()
  }
})

test('a heatmap starts with patterns and colours, and its legend turns patterns off and on', async ({ browser }) => {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  // The fill symbols of the Tract layer's renderer: picture-fill is a pattern.
  const tractFill = () => page.evaluate(() => {
    const manager = window._mapViewManager
    const view = manager.getJimuMapViewById(manager.getAllJimuMapViewIds()[0]).view
    const tract = view.map.allLayers.toArray().find((layer) => layer.type === 'feature' && layer.title === 'Tract')
    const renderer = tract?.renderer
    const symbols = [renderer?.symbol, ...(renderer?.classBreakInfos || []).map((info) => info.symbol)].filter(Boolean)
    return [...new Set(symbols.map((symbol) => symbol.type))].join(',')
  })
  try {
    await page.goto(heatmapUrl, { waitUntil: 'domcontentloaded' })
    await expect(page.getByRole('status').filter({ hasText: /\. ready$/ })).toHaveCount(1)
    const versionAlert = page.getByRole('alert').filter({ hasText: 'higher version' })
    if (await versionAlert.count()) await versionAlert.getByRole('button', { name: 'Close' }).click()
    await openLegendSection(page, 'legend')
    const patterns = page.getByRole('checkbox', { name: 'Show Patterns' })
    const colors = page.getByRole('checkbox', { name: 'Show Colors' })
    await expect(patterns).toBeChecked()
    await expect(colors).toBeChecked()
    await expect.poll(tractFill, { message: 'first paint', timeout: 20000 }).toBe('picture-fill')
    // The styled label covers its checkbox and takes the click, as a user's would.
    const patternsLabel = page.locator('label').filter({ hasText: 'Show Patterns' })
    await patternsLabel.click()
    await expect(patterns).not.toBeChecked()
    await expect.poll(tractFill, { message: 'patterns off', timeout: 20000 }).toBe('simple-fill')
    await patternsLabel.click()
    await expect.poll(tractFill, { message: 'patterns on', timeout: 20000 }).toBe('picture-fill')
  } finally {
    await context.close()
  }
})

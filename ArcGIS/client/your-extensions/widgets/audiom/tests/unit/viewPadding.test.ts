import { freeMapArea, samePadding, uncoveredViewPadding } from '../../src/runtime/viewPadding'

function box (left: number, top: number, width: number, height: number) {
  return { left, top, right: left + width, bottom: top + height }
}

describe('uncoveredViewPadding', () => {
  // Measured in the widget at 400x800: the map region under the header and
  // above the menu, with the Levels legend at its top left.
  const view = box(0, 0, 400, 800)
  const region = box(1, 151, 398, 389)
  const legend = box(9, 159, 224, 272)

  it('pads the view to the map region when there is no legend', () => {
    expect(uncoveredViewPadding(view, region, null)).toEqual({ top: 151, right: 1, bottom: 260, left: 1 })
  })

  it('leaves out the legend, keeping the part of the region right of it', () => {
    expect(freeMapArea(region, legend)).toEqual({ top: 151, right: 399, bottom: 540, left: 233 })
    expect(uncoveredViewPadding(view, region, legend)).toEqual({ top: 151, right: 1, bottom: 260, left: 233 })
  })

  it('keeps the part right of a tall legend in a wide region', () => {
    // 800x700: region left of the 320px menu, Levels legend at its top left.
    const wide = box(0, 66, 480, 569)
    const levels = box(9, 74, 288, 291)
    expect(freeMapArea(wide, levels)).toEqual({ top: 66, right: 480, bottom: 635, left: 297 })
  })

  it('does not move the map when a legend section opens or closes', () => {
    // 1280x800: Levels open, then every section closed.
    const desktop = box(1, 67, 958, 667)
    const open = box(9, 75, 288, 292)
    const closed = box(9, 75, 288, 98)
    const full = box(0, 0, 1280, 800)
    expect(uncoveredViewPadding(full, desktop, closed)).toEqual(uncoveredViewPadding(full, desktop, open))
  })

  it('uses the whole region when the legend leaves nothing to its right', () => {
    const covering = box(region.left, region.top, region.right - region.left, 50)
    expect(freeMapArea(region, covering)).toEqual(region)
  })

  it('ignores a legend outside the region', () => {
    expect(freeMapArea(region, box(500, 0, 50, 50))).toEqual(region)
  })

  it('does not pad when nothing is free', () => {
    expect(uncoveredViewPadding(view, box(0, 0, 0, 0), null)).toEqual({ top: 0, right: 0, bottom: 0, left: 0 })
  })

  it('compares paddings by their four sides', () => {
    expect(samePadding({ top: 1, right: 2, bottom: 3, left: 4 }, { top: 1, right: 2, bottom: 3, left: 4 })).toBe(true)
    expect(samePadding({ top: 1, right: 2, bottom: 3, left: 5 }, { top: 1, right: 2, bottom: 3, left: 4 })).toBe(false)
    expect(samePadding(undefined, { top: 0, right: 0, bottom: 0, left: 0 })).toBe(false)
  })
})

/**
 * The Esri view fills the widget, but the runtime's header, menu, footer and
 * legend cover parts of it. The view's padding is the covered margin, so a
 * goTo on the indicator centres it where the user can see it.
 */

export interface ViewPadding {
  top: number
  right: number
  bottom: number
  left: number
}

interface Box {
  top: number
  right: number
  bottom: number
  left: number
}

function area (box: Box): number {
  return Math.max(0, box.right - box.left) * Math.max(0, box.bottom - box.top)
}

/**
 * The free part of the runtime's map region: the region itself, or, when its
 * legend sits inside it, the larger of the parts right of and below the legend.
 */
export function freeMapArea (region: Box, legend: Box | null): Box {
  if (!legend) return region
  const overlap = {
    top: Math.max(region.top, legend.top),
    right: Math.min(region.right, legend.right),
    bottom: Math.min(region.bottom, legend.bottom),
    left: Math.max(region.left, legend.left)
  }
  if (area(overlap) === 0) return region
  const right = { top: region.top, right: region.right, bottom: region.bottom, left: Math.max(region.left, legend.right) }
  const below = { top: Math.max(region.top, legend.bottom), right: region.right, bottom: region.bottom, left: region.left }
  return area(right) >= area(below) ? right : below
}

/** The view's padding that leaves the free part of the map region as its centre area. */
export function uncoveredViewPadding (view: Box, region: Box, legend: Box | null): ViewPadding {
  const free = freeMapArea(region, legend)
  if (area(free) === 0) return { top: 0, right: 0, bottom: 0, left: 0 }
  return {
    top: Math.max(0, Math.round(free.top - view.top)),
    right: Math.max(0, Math.round(view.right - free.right)),
    bottom: Math.max(0, Math.round(view.bottom - free.bottom)),
    left: Math.max(0, Math.round(free.left - view.left))
  }
}

export function samePadding (a: Partial<ViewPadding> | null | undefined, b: ViewPadding): boolean {
  return Boolean(a) && a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left
}

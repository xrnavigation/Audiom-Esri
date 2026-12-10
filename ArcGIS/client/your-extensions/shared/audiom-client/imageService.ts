/**
 * ImageServer helpers shared by the embed resolver and the widget.
 * Pure: no ArcGIS runtime imports, so both the snapshot URL and the live
 * descriptor can be tested without a map view.
 */

/** Largest exportImage dimension that stays under common ImageServer limits. */
export const EXPORT_IMAGE_MAX_SIZE = 4096;

/** Query keys the view, not the layer, owns. A rendering rule must not override them. */
const RESERVED_EXPORT_PARAMS = new Set([
  'bbox',
  'bboxSR',
  'imageSR',
  'size',
  'format',
  'f'
]);

/** Drop a rendering or mosaic rule that would make the embed URL unusable. */
const MAX_EXPORT_PARAM_LENGTH = 6000;

/**
 * Web Mercator meters-per-pixel at level 0 for a 256px tile.
 * ArcGIS and MapLibre both use this Google/Bing pyramid.
 */
const WEB_MERCATOR_RESOLUTION_0 = 156543.03392800014;
const WEB_MERCATOR_WKIDS = new Set([3857, 102100, 102113]);
const RESOLUTION_TOLERANCE = 1e-4;

const INTERPOLATION_TO_REST: Record<string, string> = {
  nearest: 'RSP_NearestNeighbor',
  bilinear: 'RSP_BilinearInterpolation',
  cubic: 'RSP_CubicConvolution',
  majority: 'RSP_Majority'
};

export interface ServiceExtent {
  xmin: number;
  ymin: number;
  xmax: number;
  ymax: number;
  spatialReference?: { wkid?: number; latestWkid?: number; wkt?: string };
}

export interface ImageServiceDefinition {
  extent?: ServiceExtent;
  spatialReference?: ServiceExtent['spatialReference'];
  capabilities?: string;
  pixelSizeX?: number;
  pixelSizeY?: number;
  maxImageWidth?: number;
  maxImageHeight?: number;
  copyrightText?: string;
  tileInfo?: {
    rows?: number;
    cols?: number;
    spatialReference?: ServiceExtent['spatialReference'];
    lods?: Array<{ level?: number; resolution?: number }>;
  };
}

export interface ImageryLayerRendering {
  renderingRule?: { toJSON?: () => unknown } | string;
  mosaicRule?: { toJSON?: () => unknown } | string;
  bandIds?: number[];
  interpolation?: string;
  compressionQuality?: number;
}

export interface WebMercatorTiles {
  url: string;
  tileSize: number;
  minZoom: number;
  maxZoom: number;
}

export function positive(value: number | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function spatialReference(value: unknown): ServiceExtent['spatialReference'] | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const ref = value as { wkid?: unknown; latestWkid?: unknown; wkt?: unknown };
  const wkid = finiteNumber(ref.wkid);
  const latestWkid = finiteNumber(ref.latestWkid);
  const wkt = typeof ref.wkt === 'string' ? ref.wkt : undefined;
  if (wkid === undefined && latestWkid === undefined && !wkt) return undefined;
  return { wkid, latestWkid, wkt };
}

/**
 * Jimu types ImageServer `tileInfo` as an array. The REST payload is an object.
 * Read the object when it is one, and ignore the array so a bad type cannot
 * select a tile template.
 */
function tileInfoFrom(value: unknown): ImageServiceDefinition['tileInfo'] | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const raw = value as { rows?: unknown; cols?: unknown; spatialReference?: unknown; lods?: unknown };
  const lods = Array.isArray(raw.lods)
    ? raw.lods.flatMap(lod => {
      if (!lod || typeof lod !== 'object') return [];
      const item = lod as { level?: unknown; resolution?: unknown };
      return [{ level: finiteNumber(item.level), resolution: finiteNumber(item.resolution) }];
    })
    : undefined;
  return {
    rows: finiteNumber(raw.rows),
    cols: finiteNumber(raw.cols),
    spatialReference: spatialReference(raw.spatialReference),
    lods
  };
}

/**
 * Fields this embed reads from a service-info payload. Jimu's ServiceDefinition
 * does not match an ImageServer document, so the fetch result is not stored as
 * one.
 */
export function imageServiceDefinitionFrom(value: unknown): ImageServiceDefinition | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const extent = raw.extent;
  if (!extent || typeof extent !== 'object' || Array.isArray(extent)) return undefined;
  const box = extent as Record<string, unknown>;
  const xmin = finiteNumber(box.xmin);
  const ymin = finiteNumber(box.ymin);
  const xmax = finiteNumber(box.xmax);
  const ymax = finiteNumber(box.ymax);
  if (xmin === undefined || ymin === undefined || xmax === undefined || ymax === undefined) {
    return undefined;
  }
  return {
    extent: {
      xmin,
      ymin,
      xmax,
      ymax,
      spatialReference: spatialReference(box.spatialReference)
    },
    spatialReference: spatialReference(raw.spatialReference),
    capabilities: typeof raw.capabilities === 'string' ? raw.capabilities : undefined,
    pixelSizeX: finiteNumber(raw.pixelSizeX),
    pixelSizeY: finiteNumber(raw.pixelSizeY),
    maxImageWidth: finiteNumber(raw.maxImageWidth),
    maxImageHeight: finiteNumber(raw.maxImageHeight),
    copyrightText: typeof raw.copyrightText === 'string' ? raw.copyrightText : undefined,
    tileInfo: tileInfoFrom(raw.tileInfo)
  };
}

export function isExtent(extent: ServiceExtent | null | undefined): extent is ServiceExtent {
  return !!extent
    && Number.isFinite(extent.xmin)
    && Number.isFinite(extent.ymin)
    && Number.isFinite(extent.xmax)
    && Number.isFinite(extent.ymax)
    && extent.xmax > extent.xmin
    && extent.ymax > extent.ymin;
}

/** Smaller of the service maximum and the embed cap. The view export must stay under both. */
export function serviceMaxImageSize(definition?: ImageServiceDefinition): number {
  const maxWidth = positive(definition?.maxImageWidth) ?? EXPORT_IMAGE_MAX_SIZE;
  const maxHeight = positive(definition?.maxImageHeight) ?? EXPORT_IMAGE_MAX_SIZE;
  return Math.min(maxWidth, maxHeight, EXPORT_IMAGE_MAX_SIZE);
}

/**
 * Pixel size of a full-extent snapshot. The live view export uses the current
 * map instead; this size is only the backward-compatible fallback image.
 */
export function snapshotImageSize(
  extent: ServiceExtent,
  definition?: ImageServiceDefinition
): { width: number; height: number } {
  const pixelSizeX = positive(definition?.pixelSizeX) ?? 1;
  const pixelSizeY = positive(definition?.pixelSizeY) ?? pixelSizeX;
  const maxSize = serviceMaxImageSize(definition);
  const sourceWidth = (extent.xmax - extent.xmin) / pixelSizeX;
  const sourceHeight = (extent.ymax - extent.ymin) / pixelSizeY;
  const scale = Math.min(1, maxSize / sourceWidth, maxSize / sourceHeight);
  return {
    width: Math.max(1, Math.round(sourceWidth * scale)),
    height: Math.max(1, Math.round(sourceHeight * scale))
  };
}

/** Copy layer rendering onto an exportImage query without replacing the view's bbox or size. */
export function appendExportParams(
  params: URLSearchParams,
  extra?: Record<string, string>
): void {
  if (!extra) return;
  for (const [key, value] of Object.entries(extra)) {
    if (!value || RESERVED_EXPORT_PARAMS.has(key)) continue;
    params.set(key, value);
  }
}

export function snapshotExportUrl(
  serviceUrl: string,
  extent: ServiceExtent,
  wkid: number,
  definition?: ImageServiceDefinition,
  extra?: Record<string, string>
): string {
  const size = snapshotImageSize(extent, definition);
  return exportImageUrl(serviceUrl, {
    bbox: `${extent.xmin},${extent.ymin},${extent.xmax},${extent.ymax}`,
    bboxSR: String(wkid),
    imageSR: String(wkid),
    size: `${size.width},${size.height}`,
    format: 'png',
    extra
  });
}

/**
 * exportImage URL. Existing service query parameters, including a token, are kept.
 * `{z}` is not used here; callers that need an unencoded tile template must not use URL.
 */
export function exportImageUrl(
  serviceUrl: string,
  request: {
    bbox: string;
    bboxSR: string;
    imageSR: string;
    size: string;
    format?: string;
    extra?: Record<string, string>;
  }
): string {
  const service = new URL(serviceUrl);
  const path = service.pathname.replace(/\/+$/, '');
  const params = new URLSearchParams(service.search);
  appendExportParams(params, request.extra);
  params.set('bbox', request.bbox);
  params.set('bboxSR', request.bboxSR);
  params.set('imageSR', request.imageSR);
  params.set('size', request.size);
  params.set('format', request.format ?? 'png');
  params.set('f', 'image');
  return `${service.origin}${path}/exportImage?${params.toString()}`;
}

function jsonParam(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed || undefined;
  }
  if (!value || typeof value !== 'object') return undefined;
  const withJson = value as { toJSON?: () => unknown };
  const raw = typeof withJson.toJSON === 'function' ? withJson.toJSON() : value;
  if (!raw || typeof raw !== 'object') return undefined;
  try {
    return JSON.stringify(raw);
  } catch {
    return undefined;
  }
}

function bounded(value: string | undefined): string | undefined {
  if (!value || value.length > MAX_EXPORT_PARAM_LENGTH) return undefined;
  return value;
}

/**
 * Rendering state the ArcGIS viewer sends with every exportImage.
 * Oversized rules are dropped rather than blowing the embed URL; zoom
 * fidelity still works from the service defaults.
 */
export function imageryExportParams(layer: ImageryLayerRendering): Record<string, string> | undefined {
  const params: Record<string, string> = {};
  const renderingRule = bounded(jsonParam(layer.renderingRule));
  if (renderingRule) params.renderingRule = renderingRule;
  const mosaicRule = bounded(jsonParam(layer.mosaicRule));
  if (mosaicRule) params.mosaicRule = mosaicRule;
  if (layer.bandIds?.length && layer.bandIds.every(id => Number.isInteger(id))) {
    params.bandIds = layer.bandIds.join(',');
  }
  if (layer.interpolation) {
    params.interpolation = INTERPOLATION_TO_REST[layer.interpolation] ?? layer.interpolation;
  }
  if (typeof layer.compressionQuality === 'number' && Number.isFinite(layer.compressionQuality)) {
    params.compressionQuality = String(layer.compressionQuality);
  }
  return Object.keys(params).length > 0 ? params : undefined;
}

/** A cached tile already has the service default. A client rule needs exportImage. */
export function hasCustomImageryRendering(params: Record<string, string> | undefined): boolean {
  if (!params) return false;
  return Boolean(params.renderingRule || params.mosaicRule || params.bandIds);
}

function wkidOf(spatialReference: ServiceExtent['spatialReference'] | undefined): number | undefined {
  return spatialReference?.latestWkid ?? spatialReference?.wkid;
}

/**
 * MapLibre raster template when the cache is the standard Web Mercator pyramid.
 * ArcGIS tile order is level/row/col, which is `{z}/{y}/{x}`. A custom grid is
 * refused so the view export can still sharpen on zoom.
 */
export function webMercatorTileTemplate(
  serviceUrl: string,
  definition: ImageServiceDefinition | undefined
): WebMercatorTiles | undefined {
  const tileInfo = definition?.tileInfo;
  const lods = tileInfo?.lods ?? [];
  if (!tileInfo || lods.length === 0) return undefined;
  if (!WEB_MERCATOR_WKIDS.has(wkidOf(tileInfo.spatialReference) ?? 0)) return undefined;

  const tileSize = tileInfo.cols ?? tileInfo.rows;
  if (tileSize !== 256 && tileSize !== 512) return undefined;
  const resolution0 = WEB_MERCATOR_RESOLUTION_0 * (256 / tileSize);
  const levels: number[] = [];
  for (const lod of lods) {
    if (!Number.isInteger(lod.level) || lod.level == null || lod.level < 0) return undefined;
    if (typeof lod.resolution !== 'number' || !Number.isFinite(lod.resolution)) return undefined;
    const expected = resolution0 / 2 ** lod.level;
    if (Math.abs(lod.resolution - expected) / expected > RESOLUTION_TOLERANCE) return undefined;
    levels.push(lod.level);
  }

  let service: URL;
  try {
    service = new URL(serviceUrl);
  } catch {
    return undefined;
  }
  const path = service.pathname.replace(/\/+$/, '');
  return {
    url: `${service.origin}${path}/tile/{z}/{y}/{x}${service.search}`,
    tileSize,
    minZoom: Math.min(...levels),
    maxZoom: Math.max(...levels)
  };
}

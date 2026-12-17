import { AudiomSource, MapType } from "../../../../shared/audiom-client/AudiomSource";
import { AudiomEmbedConfig, VisualBaseLayerType } from "../../../../shared/audiom-client/AudiomEmbedConfig";
import { imageryExportParams } from "../../../../shared/audiom-client/imageService";
import { StepSize } from "../../../../shared/audiom-client/StepSize";
import { GeoQuad } from "../../../../shared/audiom-client/GeoQuad";
import { Coordinates } from "../../../../shared/audiom-client/Coordinates";
import { raw } from "../../../../shared/audiom-client/expressions";
import { toEsriSql } from "../../../../shared/audiom-client/expressions/serializers/EsriSqlSerializer";
import { TimeExtent as AudiomTimeExtent } from "../../../../shared/audiom-client/expressions/temporal/EsriTemporalFilter";
import { DateTimeInterval } from "../../../../shared/audiom-client/expressions/temporal/DateTimeFilter";
import { JimuMapView, MapViewManager } from "jimu-arcgis";
import FeatureLayer from 'esri/layers/FeatureLayer';
import CSVLayer from 'esri/layers/CSVLayer';
import GeoJSONLayer from 'esri/layers/GeoJSONLayer';
import MapImageLayer from 'esri/layers/MapImageLayer';
import { DEFAULT_CONFIG, DEFAULT_SOURCE_CONFIG, DEFAULT_VISUAL_BASE_LAYER, IAudiomConfig, IFilterConfig, IVisualBaseLayerConfig } from "../setting/configs";
import { FilterType } from "../setting/enums";
import { isConfigValid } from "../setting/validation/validation";
import { createLogger } from './logger';
import { LayerType, isExcludedLayerType } from './mapEnums';
import { getMapTitle } from './esriTypes';

const logger = createLogger('MapUtils');

// Constants
const DEFAULT_FEATURE_LAYER_NAME = 'Feature Layer';
const DEFAULT_CSV_LAYER_NAME = 'CSV Layer';
const DEFAULT_GEOJSON_LAYER_NAME = 'GeoJSON Layer';
const DEFAULT_SUBLAYER_NAME = 'Sublayer';

/**
 * Validates if the Audiom config is ready for use.
 * Checks API key and validates coordinates, zoom, and step size.
 */
export function isAudiomConfigValid(config: IAudiomConfig): boolean {
  return isConfigValid(config);
}

/**
 * Combine a list of filter expressions into a single SQL WHERE clause.
 * Non-empty expressions are wrapped in parentheses and joined with AND.
 * Only includes 'where' type filters (or filters with no type, for backwards compatibility).
 * @returns The combined expression string, or undefined if no valid filters.
 */
export function combineFilterExpressions(filters: IFilterConfig[]): string | undefined {
  const expressions = filters
    .filter(f => !f.filterType || f.filterType === FilterType.Where)
    .map(f => f.expression?.trim())
    .filter((expr): expr is string => !!expr)
    .map(expr => `(${expr})`)
  return expressions.length > 0 ? expressions.join(' AND ') : undefined
}

/**
 * Combine temporal (when) filters into a TimeExtent for Esri queries.
 * Each 'when' filter expression is an ISO 8601 interval: "start/end"
 * where start and end are ISO date strings or epoch milliseconds.
 * Returns the tightest intersection of all time ranges.
 */
export function combineTimeFilters(filters: IFilterConfig[]): { start: number | null, end: number | null } | undefined {
  const timeFilters = filters.filter(f => f.filterType === FilterType.When)
  if (timeFilters.length === 0) return undefined

  let latestStart: number | null = null
  let earliestEnd: number | null = null

  for (const f of timeFilters) {
    const expr = f.expression?.trim()
    if (!expr) continue
    const interval = DateTimeInterval.fromOgcDateTimeParam(expr)
    if (!interval) continue

    if (interval.start !== null) {
      const ms = interval.start.getTime()
      latestStart = latestStart !== null ? Math.max(latestStart, ms) : ms
    }
    if (interval.end !== null) {
      const ms = interval.end.getTime()
      earliestEnd = earliestEnd !== null ? Math.min(earliestEnd, ms) : ms
    }
  }

  if (latestStart === null && earliestEnd === null) return undefined
  return { start: latestStart, end: earliestEnd }
}

/**
 * Format a layer's timeExtent as an ISO 8601 interval string.
 */
function formatTimeExtent(timeExtent: { start?: Date, end?: Date }): string | undefined {
  if (!timeExtent) return undefined
  const start = timeExtent.start ?? null
  const end = timeExtent.end ?? null
  if (start === null && end === null) return undefined
  return DateTimeInterval.create(start, end).toOgcDateTimeParam()
}

/** Portal item ids are 32 hexadecimal characters. Developer Edition ids are not. */
const EXPERIENCE_ITEM_ID = /^[0-9a-fA-F]{32}$/;

/**
 * ArcGIS Online experience URL for a portal item id.
 * A Developer Edition id, a missing id, or a downloaded app is not an item id.
 */
export function experienceUrlFromAppId(appId: string | null | undefined): string | undefined {
  if (!appId || !EXPERIENCE_ITEM_ID.test(appId)) return undefined;
  return `https://experience.arcgis.com/experience/${appId}`;
}

export function audiomConfigToEmbedConfig(config: IAudiomConfig, jmv: JimuMapView | undefined, experienceUrl?: string): AudiomEmbedConfig {
  logger.debug('audiomConfigToEmbedConfig - useExistingMap:', config.useExistingMap);

  const sources = resolveSources(config, jmv);

  return AudiomEmbedConfig.dynamic({
    apiKey: config.apiKey || '',
    sources: sources,
    center: Coordinates.create(config.centerLongitude ?? DEFAULT_CONFIG.centerLongitude, config.centerLatitude ?? DEFAULT_CONFIG.centerLatitude),
    showVisualMap: config.showVisualMap ?? DEFAULT_CONFIG.showVisualMap,
    showHeading: config.showHeading ?? DEFAULT_CONFIG.showHeading,
    zoom: config.zoom ?? DEFAULT_CONFIG.zoom,
    heading: config.heading,
    stepSize: StepSize.create(config.stepSize ?? DEFAULT_CONFIG.stepSize, config.stepSizeUnit ?? DEFAULT_CONFIG.stepSizeUnit),
    soundpack: config.soundpackUrl || undefined,
    title: config.title || undefined,
    visualStyle: config.visualStyle || undefined,
    visualBaseLayers: toEmbedVisualBaseLayers(resolveVisualBaseLayers(config, jmv)),
    additionalParams: experienceUrl ? { experience: experienceUrl } : undefined,
  });
}

/**
 * Resolve the source list for an embed config.
 *
 * - When `useExistingMap` is on, prefer sources extracted from the live
 *   JimuMapView (filtered by the per-source `enabled` flag in config). If the
 *   map view returns nothing (not ready, no layers, etc.) fall back to the
 *   sources stored directly in the config.
 * - When `useExistingMap` is off, always use the config sources.
 */
function resolveSources(config: IAudiomConfig, jmv: JimuMapView | undefined): AudiomSource[] {
  // Bundled mode has no Jimu map widget. Looking one up on every indicator
  // move logs "No map view available" and never returns sources.
  if (!config.useExistingMap || !jmv?.view) {
    return getSourcesFromConfig(config);
  }

  const mapSources = getSourcesFromEsriMap(jmv, config);
  if (mapSources.length === 0) {
    logger.debug('No sources from map view, falling back to config sources');
    return getSourcesFromConfig(config);
  }

  // Respect per-source enabled flag (default true when no matching config entry).
  return mapSources.filter(mapSource => {
    const sourceConfig = config.sourceConfigs?.find(sc =>
      sc.sourceUrl === mapSource.url || sc.source === mapSource.source
    );
    return sourceConfig ? sourceConfig.enabled !== false : true;
  });
}

export function getSourcesFromConfig(config: IAudiomConfig): AudiomSource[] {
  const sourceConfigs = config?.sourceConfigs || [];

  const sources: AudiomSource[] = [];
  sourceConfigs.forEach((sourceConfig) => {
    // Skip disabled sources
    if (sourceConfig.enabled === false) {
      return;
    }

    if (sourceConfig?.sourceUrl) {
      const combinedWhere = combineFilterExpressions(sourceConfig.filters || [])
      const combinedTime = combineTimeFilters(sourceConfig.filters || [])
      const source = AudiomSource.fromEsri({
        name: sourceConfig.name,
        source: sourceConfig.source,
        url: sourceConfig.sourceUrl,
        mapType: sourceConfig.mapType || DEFAULT_SOURCE_CONFIG.mapType,
        rules: sourceConfig.rulesFileUrl || '',
        where: combinedWhere ? raw(combinedWhere) : undefined,
        time: combinedTime ? AudiomTimeExtent.fromEpochMs(combinedTime.start, combinedTime.end) : undefined
      });
      sources.push(source);
    }
  });
  return sources;
}

export function getJimuMapViewById(mapId: string, mapViewManager?: MapViewManager): JimuMapView | undefined {
  if (!mapViewManager) {
    logger.warn('MapViewManager not provided');
    return undefined;
  }

  const jimuMapViews = mapViewManager.getJimuMapViewGroup(mapId)?.jimuMapViews;
  if (!jimuMapViews || Object.keys(jimuMapViews).length === 0) {
    logger.warn(`No map view available for map ID: ${mapId}`);
    return undefined;
  }

  logger.debug(`Found ${Object.keys(jimuMapViews).length} JimuMapViews for map ID: ${mapId}`);

  // Get the first available JimuMapView from the group
  return Object.values(jimuMapViews)[0];
}

/**
 * Filters out basemap and tile layers from a map's allLayers collection.
 * Returns only operational layers that can be used as data sources.
 */
function getOperationalLayers(map: __esri.Map): __esri.Collection<__esri.Layer> {
  return map.allLayers.filter(layer => 
    !isExcludedLayerType(layer.type) &&
    !map.basemap?.baseLayers?.includes(layer)
  );
}

export function getSourcesFromEsriMap(
  jimuMapView: JimuMapView | undefined,
  config?: IAudiomConfig
): AudiomSource[] {
  return getSourceLayerPairsFromEsriMap(jimuMapView, config).map(p => p.source);
}

/**
 * Like {@link getSourcesFromEsriMap}, but also returns the originating Esri
 * layer alongside each source. Walks the operational layers exactly once.
 *
 * For sublayer-bearing layers (e.g. MapImageLayer) the returned `layer` is
 * the parent layer that carries the `visible`/`timeExtent` properties — not
 * the sublayer — which is what callers actually need.
 */
export function getSourceLayerPairsFromEsriMap(
  jimuMapView: JimuMapView | undefined,
  config?: IAudiomConfig
): Array<{ source: AudiomSource, layer: __esri.Layer }> {
  if (!jimuMapView || !jimuMapView.view) {
    logger.warn('No map view available');
    return [];
  }

  const map = jimuMapView.view.map;
  const operationalLayers = getOperationalLayers(map);

  logger.debug(`map.layers: ${map.layers.length}, map.allLayers: ${map.allLayers.length}, filtered: ${operationalLayers.length}`);

  const pairs: Array<{ source: AudiomSource, layer: __esri.Layer }> = [];
  const operational: __esri.Layer[] = [];
  operationalLayers.forEach((layer) => {
    operational.push(layer);
    processLayer(layer).forEach(source => pairs.push({ source, layer }));
  });
  // The map's floor picker must not become the embed where, or only one
  // floor loads. The field comes from the layers, not a fixed schema.
  const floorFields = floorFieldsFromLayers(operational);
  if (floorFields.length) {
    pairs.forEach(({ source }) => {
      if (!source.where) return;
      const kept = withoutFloorFilter(toEsriSql(source.where), floorFields);
      source.where = kept ? raw(kept) : undefined;
    });
  }

  // Merge rules and mapType from config if provided
  if (config) {
    pairs.forEach(({ source }) => {
      const sourceConfig = config.sourceConfigs?.find(sc =>
        sc.sourceUrl === source.url || sc.source === source.source
      );
      if (sourceConfig) {
        if (sourceConfig.rulesFileUrl) {
          source.rules = sourceConfig.rulesFileUrl;
        }
        if (sourceConfig.mapType) {
          source.mapType = sourceConfig.mapType;
        }
      }
    });
  }

  logger.debug(`Extracted ${pairs.length} sources from map`);
  return pairs;
}

function getImageryLayers(map: __esri.Map): __esri.Collection<__esri.Layer> {
  return map.allLayers.filter(layer =>
    layer.type === LayerType.IMAGERY || layer.type === LayerType.IMAGERY_TILE
  );
}

/** Imagery layer that can be imported as an image server base layer. */
export interface MapImageryLayer {
  /** ImageServer URL. Layers without one are omitted. */
  url: string;
  /** Layer title, or id when the title is blank. */
  name?: string;
  visible: boolean;
  /** Rendering, mosaic, and band parameters the viewer applies to each export. */
  exportParams?: Record<string, string>;
}

/**
 * Imagery layers on the map, including basemap and operational layers.
 * Prefers each layer's title and falls back to its id. Layers without a
 * service URL cannot become image server base layers and are omitted.
 */
export function getMapImageryLayers(map: __esri.Map | null | undefined): MapImageryLayer[] {
  if (!map?.allLayers) {
    return [];
  }

  const layers: MapImageryLayer[] = [];
  getImageryLayers(map).forEach(layer => {
    const url = imageryServiceUrl(layer);
    if (!url) {
      return;
    }
    const name = layer.title?.trim() || layer.id?.trim() || undefined;
    const exportParams = imageryExportParams(layer as Parameters<typeof imageryExportParams>[0]);
    layers.push({
      url,
      name,
      visible: layer.visible !== false,
      ...(exportParams ? { exportParams } : {})
    });
  });
  return layers;
}

/**
  Returns the total number of imagery layers from the current map.
 */
export function getMapImageryLayerCount(map: __esri.Map | null | undefined): number {
  if (!map?.allLayers) {
    return 0;
  }
  
  return getImageryLayers(map).length;
}

function imageryServiceUrl(layer: __esri.Layer): string | undefined {
  const url = (layer as __esri.Layer & { url?: string }).url;
  if (typeof url !== 'string') {
    return undefined;
  }
  const trimmed = url.trim();
  return trimmed || undefined;
}

/** Compare service URLs without trailing-slash or case differences. */
export function normalizeLayerUrl(url: string | undefined): string | undefined {
  const trimmed = url?.trim();
  if (!trimmed) return undefined;
  return trimmed.replace(/\/+$/, '').toLowerCase();
}

/** Map imagery layer → image server base layer imported from the map. */
export function toImageServerBaseLayer(layer: MapImageryLayer): IVisualBaseLayerConfig {
  return {
    ...DEFAULT_VISUAL_BASE_LAYER,
    url: layer.url,
    type: VisualBaseLayerType.ImageServer,
    position: undefined,
    visible: layer.visible,
    layerName: layer.name ?? '',
    layerNameLocked: !layer.name,
    fromMap: true,
    exportParams: layer.exportParams
  };
}

/**
 * Replace the visual base layer list with imagery imported from the map.
 *
 * Used while "Use Existing Map" is on. The result contains only imported
 * layers, in map order. Previous layers — static images, hand-added image
 * servers, and imagery that has left the map — are removed.
 *
 * A saved image-server layer whose URL matches an import keeps the user's
 * layer name and visibility. Those are edits to the imported layer, not a
 * separate base layer.
 */
export function mergeVisualBaseLayers(
  current: IVisualBaseLayerConfig[] | undefined,
  imported: IVisualBaseLayerConfig[]
): IVisualBaseLayerConfig[] {
  const currentByUrl = new Map<string, IVisualBaseLayerConfig>();
  for (const layer of current ?? []) {
    const url = normalizeLayerUrl(layer.url);
    if (!url || currentByUrl.has(url)) continue;
    if (layer.fromMap || layer.type === VisualBaseLayerType.ImageServer) {
      currentByUrl.set(url, layer);
    }
  }

  const seen = new Set<string>();
  const merged: IVisualBaseLayerConfig[] = [];
  for (const layer of imported) {
    const url = normalizeLayerUrl(layer.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const existing = currentByUrl.get(url);
    merged.push(existing ? mergeMatchedImageryLayer(existing, layer) : layer);
  }
  return merged;
}

function mergeMatchedImageryLayer(
  current: IVisualBaseLayerConfig,
  fresh: IVisualBaseLayerConfig
): IVisualBaseLayerConfig {
  const keepName = current.layerName?.trim();
  return {
    ...current,
    url: current.url?.trim() || fresh.url,
    type: VisualBaseLayerType.ImageServer,
    fromMap: true,
    position: undefined,
    layerName: keepName ? current.layerName : fresh.layerName,
    layerNameLocked: current.layerNameLocked ?? fresh.layerNameLocked,
    visible: current.visible !== undefined ? current.visible : fresh.visible,
    exportParams: fresh.exportParams
  };
}

/**
 * Sorted service URLs used to detect imagery membership changes.
 * Pass `fromMapOnly` for saved config so hand-added image servers do not
 * look like a map diff.
 */
export function serializeImageryForDiff(
  layers: IVisualBaseLayerConfig[] | undefined,
  fromMapOnly = false
): string {
  const urls = (layers ?? [])
    .filter(layer => !fromMapOnly || layer.fromMap === true)
    .map(layer => normalizeLayerUrl(layer.url))
    .filter((url): url is string => !!url)
    .sort();
  return JSON.stringify(urls);
}

/**
 * Visual base layers for an embed config.
 *
 * When `useExistingMap` is on and the map view is ready, only imagery imported
 * from that map is used. Saved layers that are not on the map are dropped.
 * Otherwise the saved list is used.
 */
function resolveVisualBaseLayers(
  config: IAudiomConfig,
  jmv: JimuMapView | undefined
): IVisualBaseLayerConfig[] {
  const current = config.visualBaseLayers || [];
  if (!config.useExistingMap) {
    return current;
  }
  const map = jmv?.view?.map;
  if (!map) {
    return current;
  }
  const imported = getMapImageryLayers(map).map(toImageServerBaseLayer);
  return mergeVisualBaseLayers(current, imported);
}

function toEmbedVisualBaseLayers(layers: IVisualBaseLayerConfig[]) {
  if (layers.length === 0) return undefined;
  return layers.map(layer => ({
    url: layer.url,
    type: layer.type ?? VisualBaseLayerType.Image,
    position: layer.position ? GeoQuad.parse(layer.position) : undefined,
    exportParams: layer.exportParams,
    visible: layer.visible !== undefined ? layer.visible : true,
    layerName: layer.layerName?.trim() || undefined,
  }));
}

/**
 * Removes rules file URLs from source configs for diff comparison.
 * Rules files should not trigger a map change detection.
 */
export function sanitizeSourceConfigsForDiff<T extends { rulesFileUrl?: string }>(sourceConfigs: T[]): T[] {
  return sourceConfigs.map((sc): T => ({ ...sc, rulesFileUrl: undefined }));
}

export function extractMapConfigFromEsriMap(mapId: string, mapViewManager?: MapViewManager): {
  title?: string;
  centerLatitude?: number;
  centerLongitude?: number;
  zoom?: number;
  sourceConfigs?: Array<{
    name?: string;
    source?: string;
    sourceUrl?: string;
    mapType?: MapType;
    rulesFileUrl?: string;
    filters?: IFilterConfig[];
    enabled?: boolean;
  }>;
  visualBaseLayers?: IVisualBaseLayerConfig[];
} | null {
  const jimuMapView = getJimuMapViewById(mapId, mapViewManager);

  if (!jimuMapView || !jimuMapView.view) {
    return null;
  }

  return mapConfigFromView(jimuMapView.view);
}

/** Center, zoom, title, operational layers, and imagery of a drawn Esri view. */
export function mapConfigFromView(view: {
  center?: { latitude?: number, longitude?: number }
  zoom?: number
  map?: __esri.Map
} | null | undefined): {
  title?: string;
  centerLatitude?: number;
  centerLongitude?: number;
  zoom?: number;
  sourceConfigs?: Array<{
    name?: string;
    source?: string;
    sourceUrl?: string;
    mapType?: MapType;
    rulesFileUrl?: string;
    filters?: IFilterConfig[];
    enabled?: boolean;
  }>;
  /** Always present when a view is read, including an empty list. */
  visualBaseLayers?: IVisualBaseLayerConfig[];
} | null {
  if (!view?.map || !view.center) return null
  const center = view.center;
  const zoom = view.zoom;
  if (center.latitude == null || center.longitude == null || zoom == null) return null

  // Extract title from the map's portal item if available
  const mapTitle = getMapTitle(view.map);
  
  // Extract sources from the map, respecting layer visibility
  // Use allLayers and filter out basemap layers
  const sourceConfigs: Array<{
    name?: string;
    source?: string;
    sourceUrl?: string;
    mapType?: MapType;
    rulesFileUrl?: string;
    filters?: IFilterConfig[];
    enabled?: boolean;
  }> = [];

  // Get sources from map (without config, so no rules merged) — paired with
  // their originating layer so we can read visibility/timeExtent without a
  // second pass over allLayers.
  const sourceLayerPairs = getSourceLayerPairsFromEsriMap({ view } as JimuMapView);

  sourceLayerPairs.forEach(({ source, layer }) => {
    const filters: IFilterConfig[] = []
    if (source.where) {
      const expr = toEsriSql(source.where)
      filters.push({ expression: expr, mapExpression: expr, filterType: FilterType.Where, mapFilterType: FilterType.Where, locked: true, fromMap: true })
    }
    // Extract timeExtent from the layer if available (FeatureLayer, etc.)
    const layerTimeExtent = layer && hasTimeExtent(layer) ? layer.timeExtent : undefined
    if (layerTimeExtent) {
      const timeExpr = formatTimeExtent(layerTimeExtent)
      if (timeExpr) {
        filters.push({ expression: timeExpr, mapExpression: timeExpr, filterType: FilterType.When, mapFilterType: FilterType.When, locked: true, fromMap: true })
      }
    }

    sourceConfigs.push({
      name: source.name,
      source: source.source,
      sourceUrl: source.url,
      mapType: source.mapType,
      filters,
      // Don't include rulesFileUrl - it's not from the map and shouldn't affect diff
      enabled: layer?.visible ?? true
    });
  });

  // Esri zoom levels are 1 higher than the equivalent for Audiom/Mapbox
  // https://developers.arcgis.com/documentation/spatial-analysis-services/reference/zoom-levels-scale/
  const esriToAudiomZoomOffset = 1;

  return {
    title: mapTitle,
    centerLatitude: center.latitude,
    centerLongitude: center.longitude,
    zoom: Math.max(zoom - esriToAudiomZoomOffset, 0),
    sourceConfigs: sourceConfigs.length > 0 ? sourceConfigs : undefined,
    // Always an array so an empty map can drop imagery that was imported earlier.
    visualBaseLayers: getMapImageryLayers(view.map).map(toImageServerBaseLayer)
  };
}

function processLayer(layer: __esri.Layer): AudiomSource[] {
  logger.debug(`Processing layer: ${layer.title} (type: ${layer.type})`);

  let source: AudiomSource | null = null;

  switch (layer.type) {
    case LayerType.FEATURE:
      source = processFeatureLayer(layer as FeatureLayer);
      return source ? [source] : [];

    case LayerType.CSV:
      source = processCSVLayer(layer as CSVLayer);
      return source ? [source] : [];

    case LayerType.GEOJSON:
      source = processGeoJSONLayer(layer as GeoJSONLayer);
      return source ? [source] : [];

    case LayerType.MAP_IMAGE:
      return processMapImageLayer(layer as MapImageLayer);

    default:
      return [];
  }
}

const FLOOR_SQL_WORDS = new Set(['AND', 'OR', 'NOT', 'IN', 'IS', 'NULL', 'LIKE', 'BETWEEN', 'TRUE', 'FALSE'])

function unwrapParens (expression: string): string {
  let text = expression.trim()
  while (text.startsWith('(') && text.endsWith(')') && wrapsWhole(text)) {
    text = text.slice(1, -1).trim()
  }
  return text
}

function wrapsWhole (text: string): boolean {
  let depth = 0
  let quote = false
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (ch === "'") {
      if (quote && text[i + 1] === "'") {
        i += 1
        continue
      }
      quote = !quote
      continue
    }
    if (quote) continue
    if (ch === '(') depth += 1
    else if (ch === ')') {
      depth -= 1
      if (depth === 0 && i !== text.length - 1) return false
    }
  }
  return depth === 0
}

function splitTopLevelAnd (expression: string): string[] {
  const text = unwrapParens(expression)
  const parts: string[] = []
  let depth = 0
  let quote = false
  let start = 0
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (ch === "'") {
      if (quote && text[i + 1] === "'") {
        i += 1
        continue
      }
      quote = !quote
      continue
    }
    if (quote) continue
    if (ch === '(') depth += 1
    else if (ch === ')') depth -= 1
    else if (depth === 0 && text.slice(i, i + 5).toUpperCase() === ' AND ') {
      parts.push(text.slice(start, i).trim())
      i += 4
      start = i + 1
    }
  }
  const tail = text.slice(start).trim()
  if (tail) parts.push(tail)
  return parts
}

function isFloorClause (clause: string, floorFields: readonly string[]): boolean {
  const wanted = new Set(floorFields.map((field) => field.toUpperCase()))
  if (!wanted.size) return false
  const unquoted = clause.replace(/'(?:''|[^'])*'/g, ' ')
  const names = unquoted.match(/[A-Za-z_][A-Za-z0-9_]*/g) || []
  const fields = names.filter((name) => !FLOOR_SQL_WORDS.has(name.toUpperCase()))
  return fields.length > 0 && fields.every((name) => wanted.has(name.toUpperCase()))
}

function selectorField (clause: string): string | undefined {
  const text = unwrapParens(clause)
  const match = text.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*(?:=|IN)\s*/i)
  return match?.[1]
}

/** LEVEL_ID and FLOOR_CODE. State and NAME are geographic filters, not floors. */
function looksLikeFloorField (name: string): boolean {
  return /level|floor/i.test(name)
}

/**
 * Fields the map itself uses to pick a floor: floorInfo, or a floor-like
 * equality/IN field shared by more than one layer. State = 'Hawaii' on
 * Tract and County is a geographic filter. Treating it as a floor strips it
 * from the source configuration and the embed reloads the national layer.
 */
export function floorFieldsFromLayers (layers: Array<{
  id?: string
  title?: string
  definitionExpression?: string | null
  floorInfo?: { field?: string } | null
  fields?: Array<{ name?: string }>
}>): string[] {
  const fields: string[] = []
  const seen = new Set<string>()
  const add = (field?: string) => {
    if (!field || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(field)) return
    const key = field.toUpperCase()
    if (seen.has(key)) return
    seen.add(key)
    fields.push(field)
  }
  const selectors: string[] = []
  for (const layer of layers) {
    add(layer.floorInfo?.field)
    for (const clause of splitTopLevelAnd(layer.definitionExpression || '')) {
      const field = selectorField(clause)
      if (field) selectors.push(field)
    }
  }
  for (const field of selectors) {
    if (!looksLikeFloorField(field)) continue
    const holders = layers.filter((layer) =>
      layer.fields?.some((item) => item.name?.toUpperCase() === field.toUpperCase())
    )
    if (holders.length >= 2) add(field)
  }
  return fields
}

/**
 * Drop the map's floor-picker clause so the embed can load every floor.
 * Other filters stay. Without a floor field list, the expression is unchanged.
 */
export function withoutFloorFilter (
  expression: string | null | undefined,
  floorFields: readonly string[] = []
): string | undefined {
  if (!expression?.trim()) return undefined
  if (!floorFields.length) return expression
  const clauses = splitTopLevelAnd(expression)
  if (!clauses.some((clause) => isFloorClause(clause, floorFields))) return expression
  const kept = clauses.filter((clause) => !isFloorClause(clause, floorFields))
  if (!kept.length) return undefined
  return kept.map((clause) => `(${unwrapParens(clause)})`).join(' AND ')
}

function expressionWhere (expression: string | null | undefined) {
  return expression?.trim() ? raw(expression) : undefined
}

interface LayerTimeExtent {
  start?: Date
  end?: Date
}

function hasTimeExtent (
  layer: __esri.Layer
): layer is __esri.Layer & { timeExtent?: LayerTimeExtent | null } {
  return 'timeExtent' in layer
}

function processFeatureLayer(layer: FeatureLayer | null): AudiomSource | null {
  if (!layer || !layer.url) {
    return null;
  }

  const source = AudiomSource.fromEsri({
    name: layer.title || DEFAULT_FEATURE_LAYER_NAME,
    source: layer.id,
    url: `${layer.url}/${layer.layerId}`,
    mapType: MapType.Indoor,
    where: expressionWhere(layer.definitionExpression)
  });

  logger.debug(`Found FeatureLayer: ${layer.title} - ${layer.url}`);
  return source;
}

function processCSVLayer(layer: CSVLayer | null): AudiomSource | null {
  if (!layer || !layer.url) {
    return null;
  }

  const source = AudiomSource.fromGeoJsonUrl(
    layer.url,
    layer.title || DEFAULT_CSV_LAYER_NAME
  );

  logger.debug(`Found CSV layer: ${layer.title} - ${layer.url}`);
  return source;
}

function processGeoJSONLayer(layer: GeoJSONLayer | null): AudiomSource | null {
  if (!layer || !layer.url) {
    return null;
  }

  const source = AudiomSource.fromGeoJsonUrl(
    layer.url,
    layer.title || DEFAULT_GEOJSON_LAYER_NAME
  );
  
  logger.debug(`Found GeoJSON layer: ${layer.title} - ${layer.url}`);
  return source;
}

function processMapImageLayer(layer: MapImageLayer | null): AudiomSource[] {
  const sources: AudiomSource[] = [];

  if (!layer || !layer.sublayers) {
    return sources;
  }

  layer.sublayers.forEach((sublayer) => {
    if (!sublayer.url) {
      return;
    }

    const source = AudiomSource.fromEsri({
      name: sublayer.title || DEFAULT_SUBLAYER_NAME,
      source: `${layer.id}_${sublayer.id}`,
      url: sublayer.url,
      mapType: MapType.Indoor,
      where: expressionWhere(sublayer.definitionExpression)
    });

    sources.push(source);
    logger.debug(`Found sublayer: ${sublayer.title} - ${sublayer.url}`);
  });

  return sources;
}

import { ServiceManager, geometryUtils, loadArcGISJSAPIModule } from 'jimu-core';
import { AudiomSource, Coordinates, StepSize, type IAudiomSource } from '@xrnavigation/audiom-embedder';
import { FilterMode, VisualStyle } from '@xrnavigation/audiom-embedder/dist/AudiomEmbedConfig';
import { GeoQuad, type IGeoQuad } from '@xrnavigation/audiom-embedder/dist/GeoQuad';
import {
  hasCustomImageryRendering,
  imageServiceDefinitionFrom,
  isExtent,
  serviceMaxImageSize,
  snapshotExportUrl,
  webMercatorTileTemplate,
  type ServiceExtent
} from './imageService';

/**
 * Image-server overlay resolution for the Experience Builder widget.
 * @xrnavigation/audiom-embedder owns the shared embed types. It does not yet
 * refetch an ImageServer for the current view, and that resolution needs the
 * ArcGIS JS API, so it stays in this repository.
 */
export { FilterMode, VisualStyle };

// Type of base layer for visual map: a static image, or a live ArcGIS image service
export enum VisualBaseLayerType {
  // Static image overlay URL
  Image = 'image',

  // ArcGIS ImageServer. The embed refetches exportImage for the current view.
  ImageServer = 'imageServer',

  // Cached ImageServer whose tile grid matches the Web Mercator pyramid.
  ImageServerTiles = 'imageServerTiles'
}

/**
 * Visual base layer input. `position` may be a GeoQuad or a plain corner object.
 */
export interface IVisualBaseLayer {
  /** URL for the visual base layer image overlay */
  url: string;

  /** Base layer source.  Defaults to Image for backward compatibility. */
  type?: VisualBaseLayerType;

  /** Position quad for the visual base layer */
  position?: IGeoQuad;

  /** Whether the visual base layer is visible. Defaults to true. */
  visible?: boolean;

  // Optional name for visual base layer if url prediction is not sufficient.  If not provided, a name will be generated from the URL.
  layerName?: string;

  /**
   * ImageServer root. Set when `url` is a static snapshot kept for an older
   * embed that cannot refetch on zoom. The current embed uses this URL.
   */
  serviceUrl?: string;

  /** `{z}/{y}/{x}` template when the service cache matches Web Mercator. */
  tileTemplate?: string;

  /** exportImage parameters that do not change with the view (rendering, mosaic, bands). */
  exportParams?: Record<string, string>;

  /** Largest exportImage edge the service accepts, already capped. */
  maxImageSize?: number;

  /** Tile edge in pixels. Only set for a Web Mercator tile template. */
  tileSize?: number;

  minZoom?: number;
  maxZoom?: number;

  /** Service copyright, shown with the overlay. */
  attribution?: string;
}

/**
 * Configuration interface for Audiom embedded map
 */
export interface IAudiomEmbedConfig {
  /**
   * Embed ID - numeric for static maps, "dynamic" for dynamic maps
   */
  embedId: string | number;

  /**
   * API key for fetching map data (Required)
   */
  apiKey: string;

  /**
   * Data source(s) for the map
   * Can be a single source or array of sources
   */
  sources?: IAudiomSource[] | string[];

  /**
   * Map center coordinates [longitude, latitude]
   * Takes precedence over separate latitude/longitude
   */
  center?: Coordinates;

  /**
   * Latitude for map center (used if center is not provided)
   */
  latitude?: number;

  /**
   * Longitude for map center (used if center is not provided)
   */
  longitude?: number;

  /**
   * Initial zoom level
   */
  zoom?: number;

  /**
   * Soundpack identifier or path
   */
  soundpack?: string;

  /**
   * Enable demo mode
   */
  demo?: boolean;

  /**
   * Custom title for the map
   */
  title?: string;

  /**
   * Show visual map component
   */
  showVisualMap?: boolean;

  /**
   * HTML heading level (1-6)
   */
  heading?: 1 | 2 | 3 | 4 | 5 | 6;

  /**
   * Show heading element
   */
  showHeading?: boolean;

  /**
   * Step size for navigation
   */
  stepSize?: StepSize | string;

  /**
   * Comma-separated list of object types to filter map features
   */
  filters?: string[];

  /**
   * Controls how filters are applied
   * @default FilterMode.Scan
   */
  filterMode?: FilterMode;

  /**
   * Visual rendering style
   */
  visualStyle?: VisualStyle;

  /**
   * Visual base layer image overlays with optional positioning
   */
  visualBaseLayers?: IVisualBaseLayer[];

  /**
   * Origins allowed to send messages via the PostMessage API.
   * Set to '*' to allow any origin (development only).
   * The PostMessage API is disabled by default.
   */
  allowedOrigins?: string[] | string;

  /**
   * Additional custom parameters
   */
  additionalParams?: Record<string, string | number | boolean>;
}

/**
 * Audiom embedded map configuration.
 */
export class AudiomEmbedConfig implements IAudiomEmbedConfig {
  embedId: string | number;
  apiKey: string;
  sources?: AudiomSource[];
  center?: Coordinates;
  latitude?: number;
  longitude?: number;
  zoom?: number;
  soundpack?: string;
  demo?: boolean;
  title?: string;
  showVisualMap?: boolean;
  heading?: 1 | 2 | 3 | 4 | 5 | 6;
  showHeading?: boolean;
  stepSize?: StepSize;
  filters?: string[];
  filterMode?: FilterMode;
  visualStyle?: VisualStyle;
  visualBaseLayers?: IVisualBaseLayer[];
  allowedOrigins?: string[] | string;
  additionalParams?: Record<string, string | number | boolean>;

  /**
   * Default base URL for Audiom API
   */
  static defaultBaseURL = 'https://audiom-staging.herokuapp.com';

  constructor(config: IAudiomEmbedConfig) {
    // Required
    this.embedId = config.embedId;
    this.apiKey = config.apiKey;

    // Sources
    if (config.sources) {
      this.sources = config.sources.map(source => 
        typeof source === 'string' 
          ? AudiomSource.fromName(source)
          : new AudiomSource(source)
      );
    }

    // Location
    this.center = config.center;
    this.latitude = config.latitude;
    this.longitude = config.longitude;

    // Map settings
    this.zoom = config.zoom;
    this.soundpack = config.soundpack;
    this.demo = config.demo;
    this.title = config.title;
    this.showVisualMap = config.showVisualMap;
    this.heading = config.heading;
    this.showHeading = config.showHeading;

    // Step size
    if (config.stepSize) {
      this.stepSize = typeof config.stepSize === 'string'
        ? StepSize.parse(config.stepSize)
        : config.stepSize;
    }

    this.filters = config.filters;
    this.filterMode = config.filterMode;
    this.visualStyle = config.visualStyle;
    // Copy corners into GeoQuad instances so serialization always has toString().
    // JSON and Immutable records satisfy IGeoQuad but are not class instances.
    this.visualBaseLayers = config.visualBaseLayers?.map(layer => ({
      url: layer.url,
      type: layer.type,
      position: layer.position ? GeoQuad.from(layer.position) : undefined,
      visible: layer.visible,
      layerName: layer.layerName,
      serviceUrl: layer.serviceUrl,
      tileTemplate: layer.tileTemplate,
      exportParams: layer.exportParams,
      maxImageSize: layer.maxImageSize,
      tileSize: layer.tileSize,
      minZoom: layer.minZoom,
      maxZoom: layer.maxZoom,
      attribution: layer.attribution
    }));
    this.allowedOrigins = config.allowedOrigins;
    this.additionalParams = config.additionalParams;
  }

  /**
   * Create a dynamic embed configuration
   */
  static dynamic(config: Omit<IAudiomEmbedConfig, 'embedId'>): AudiomEmbedConfig {
    return new AudiomEmbedConfig({
      ...config,
      embedId: 'dynamic'
    });
  }

  /**
   * Create a static embed configuration with a numeric ID
   */
  static static(embedId: number, apiKey: string, additionalConfig?: Partial<IAudiomEmbedConfig>): AudiomEmbedConfig {
    return new AudiomEmbedConfig({
      embedId,
      apiKey,
      ...additionalConfig
    });
  }

  /**
   * Convert configuration to query parameters as key-value pairs.
   * ImageServer layers are passed through unchanged. Call
   * {@link resolveVisualBaseLayers} first so each one carries a geographic
   * extent and, when the service allows it, a live export or tile template.
   */
  toQueryParams(): Record<string, string> {
    const params: Record<string, string> = {};

    // Required
    params.apiKey = this.apiKey;

    // Sources
    if (this.sources && this.sources.length > 0) {
      const sourceNames = this.sources.map(s => s.source).join(',');

      const sourceKey = "sources"
      params[sourceKey] = sourceNames;

      // Add source-specific parameters
      this.sources.forEach(source => {
        const sourceParams = source.toQueryParams();
        Object.assign(params, sourceParams);
      });
    }

    // Center coordinates (takes precedence)
    if (this.center) {
      params.center = this.center.toString();
    } else {
      // Fallback to latitude/longitude
      if (this.latitude !== undefined) {
        params.latitude = String(this.latitude);
      }
      if (this.longitude !== undefined) {
        params.longitude = String(this.longitude);
      }
    }

    // Optional parameters
    if (this.title) {
      params.title = this.title;
    }
    if (this.zoom !== undefined) {
      params.zoom = String(this.zoom);
    }
    if (this.soundpack) {
      params.soundpack = this.soundpack;
    }
    if (this.demo !== undefined) {
      params.demo = String(this.demo);
    }
    if (this.showVisualMap !== undefined) {
      params.showVisualMap = String(this.showVisualMap);
    }
    if (this.heading !== undefined) {
      params.heading = String(this.heading);
    }
    if (this.showHeading !== undefined) {
      params.showHeading = String(this.showHeading);
    }
    if (this.stepSize) {
      params.stepsize = this.stepSize.toString();
    }
    if (this.filters && this.filters.length > 0) {
      params.filters = this.filters.join(',');
    }
    if (this.filterMode) {
      params.filterMode = this.filterMode;
    }
    if (this.visualStyle) {
      params.visualStyle = this.visualStyle;
    }
    if (this.visualBaseLayers && this.visualBaseLayers.length > 0) {
      this.visualBaseLayers.forEach((layer, index) => {
        params[`visualbaselayer${index}`] = layer.url;
        
         const layerName = layer.layerName?.trim();
          if (layerName) {
            params[`visualbaselayername${index}`] = layerName;
          }

        if (layer.position) {
          params[`visualbaselayerposition${index}`] = layer.position.toString();
        }
        if (layer.type && layer.type !== VisualBaseLayerType.Image) {
          params[`visualbaselayertype${index}`] = layer.type;
        }
        if (layer.serviceUrl) {
          params[`visualbaselayerservice${index}`] = layer.serviceUrl;
        }
        if (layer.tileTemplate) {
          params[`visualbaselayertiles${index}`] = layer.tileTemplate;
        }
        if (layer.maxImageSize) {
          params[`visualbaselayermaxsize${index}`] = String(layer.maxImageSize);
        }
        if (layer.exportParams && Object.keys(layer.exportParams).length > 0) {
          params[`visualbaselayerparams${index}`] = JSON.stringify(layer.exportParams);
        }
        if (layer.tileSize) {
          params[`visualbaselayertilesize${index}`] = String(layer.tileSize);
        }
        if (layer.minZoom !== undefined) {
          params[`visualbaselayerminzoom${index}`] = String(layer.minZoom);
        }
        if (layer.maxZoom !== undefined) {
          params[`visualbaselayermaxzoom${index}`] = String(layer.maxZoom);
        }
        const attribution = layer.attribution?.trim();
        if (attribution) {
          params[`visualbaselayerattribution${index}`] = attribution;
        }
      });
    }
    if (this.allowedOrigins) {
      params.allowedOrigins = Array.isArray(this.allowedOrigins)
        ? this.allowedOrigins.join(',')
        : this.allowedOrigins;
    }

    // Additional custom parameters
    if (this.additionalParams) {
      Object.entries(this.additionalParams).forEach(([key, value]) => {
        params[key] = String(value);
      });
    }

    return params;
  }

  /**
   * Attach a geographic extent to each ImageServer layer and choose how the
   * embed should draw it. A Web Mercator cache with no client rendering rule
   * becomes a tile template. Otherwise the service URL is kept so the embed
   * can call exportImage for the current view. The url remains a full-extent
   * snapshot when that export works, so an older embed still shows a picture.
   * A failed export probe does not drop the layer: the embed still receives
   * the service URL and extent.
   */
  async resolveVisualBaseLayers(): Promise<void> {
    if (!this.visualBaseLayers?.length) {
      return;
    }

    const resolved: IVisualBaseLayer[] = [];

    for (const layer of this.visualBaseLayers) {

      // ignore layers that are not visible
      if(layer.visible === false) {
        continue;
      }

      // A static image, or an image service that was already resolved.
      const alreadyResolved = Boolean(layer.serviceUrl || layer.tileTemplate);
      if (alreadyResolved || (layer.type ?? VisualBaseLayerType.Image) !== VisualBaseLayerType.ImageServer) {
        resolved.push(layer);
        continue;
      }

      const imageLayer = await resolveImageServiceLayer(layer);
      if (imageLayer) {
        resolved.push(imageLayer);
      }
    }
    this.visualBaseLayers = resolved;
  }

  /**
   * Generate the complete embed URL
   */
  toUrl(baseUrl: string = AudiomEmbedConfig.defaultBaseURL): string {
    const params = this.toQueryParams();
    const queryString = Object.entries(params)
      .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
      .join('&');

    return `${baseUrl}/embed/${this.embedId}?${queryString}`;
  }

  /** 
   * Generate an embed URL with custom base URL
   */
  toUrlWithBase(baseUrl: string): string {
    return this.toUrl(baseUrl);
  }
}

/**
 * Turn an ImageServer URL into a live overlay the embed can refetch.
 * `capabilities` is not a reliable Export Image signal, so a small export is
 * probed. The snapshot URL is public; a blob URL cannot cross into the iframe.
 */
async function resolveImageServiceLayer(layer: IVisualBaseLayer): Promise<IVisualBaseLayer | undefined> {
  const sourceUrl = layer.serviceUrl || layer.url;
  const queryAt = sourceUrl.indexOf('?');
  const path = (queryAt === -1 ? sourceUrl : sourceUrl.slice(0, queryAt)).replace(/\/+$/, '');
  const serviceUrl = queryAt === -1 ? path : `${path}${sourceUrl.slice(queryAt)}`;
  if (!/\/ImageServer$/i.test(path)) {
    return undefined;
  }

  let definition: ReturnType<typeof imageServiceDefinitionFrom>;
  try {
    const info = await ServiceManager.getInstance().fetchServiceInfo(serviceUrl);
    definition = imageServiceDefinitionFrom(info?.definition);
  } catch {
    return undefined;
  }

  const extent = definition?.extent;
  if (!isExtent(extent)) {
    return undefined;
  }

  const wkid = extent.spatialReference?.latestWkid
    ?? extent.spatialReference?.wkid
    ?? definition?.spatialReference?.latestWkid
    ?? definition?.spatialReference?.wkid;
  if (!wkid) {
    return undefined;
  }

  const position = await extentToGeoQuad(extent, wkid);
  if (!position) {
    return undefined;
  }

  let exportUrl: string | undefined;
  try {
    exportUrl = snapshotExportUrl(serviceUrl, extent, wkid, definition, layer.exportParams);
  } catch {
    exportUrl = undefined;
  }
  const canExport = exportUrl ? await canExportImage(exportUrl) : false;
  const tiles = hasCustomImageryRendering(layer.exportParams)
    ? undefined
    : webMercatorTileTemplate(serviceUrl, definition);
  // A failed probe is not proof the embed cannot draw. CORS, a token, or a
  // JSON body the probe does not recognize must not drop the layer. The embed
  // still has the service and its extent, and requests exportImage itself.

  const attribution = definition?.copyrightText?.trim() || undefined;
  if (tiles) {
    return {
      url: canExport && exportUrl ? exportUrl : serviceUrl,
      serviceUrl,
      type: VisualBaseLayerType.ImageServerTiles,
      tileTemplate: tiles.url,
      tileSize: tiles.tileSize,
      minZoom: tiles.minZoom,
      maxZoom: tiles.maxZoom,
      position,
      layerName: layer.layerName,
      attribution
    };
  }

  return {
    url: exportUrl ?? serviceUrl,
    serviceUrl,
    type: VisualBaseLayerType.ImageServer,
    position,
    layerName: layer.layerName,
    exportParams: layer.exportParams,
    maxImageSize: serviceMaxImageSize(definition),
    attribution
  };
}

/** Confirm the operation returns an image. A JSON error body means it does not. */
async function canExportImage(exportUrl: string): Promise<boolean> {
  const probe = new URL(exportUrl);
  probe.searchParams.set('size', '64,64');
  probe.searchParams.set('f', 'json');
  try {
    const response = await fetch(probe.toString());
    if (!response.ok) {
      return false;
    }
    const body = await response.json() as { href?: string; error?: unknown };
    return typeof body.href === 'string' && !body.error;
  } catch {
    return false;
  }
}

const GEOGRAPHIC_WKIDS = new Set([4326, 4269]);

/**
 * Overlay corners are longitude/latitude. Geographic extents are used directly.
 * Projected extents are converted with the ArcGIS projection engine.
 */
async function extentToGeoQuad(extent: ServiceExtent, wkid: number): Promise<GeoQuad | undefined> {
  const corners = [
    [extent.xmin, extent.ymax],
    [extent.xmax, extent.ymax],
    [extent.xmax, extent.ymin],
    [extent.xmin, extent.ymin]
  ];
  if (GEOGRAPHIC_WKIDS.has(wkid)) {
    return GeoQuad.fromArray(corners);
  }

  try {
    const [Point, SpatialReference] = await Promise.all([
      loadArcGISJSAPIModule('esri/geometry/Point'),
      loadArcGISJSAPIModule('esri/geometry/SpatialReference')
    ]) as [
      new (properties: { x: number; y: number; spatialReference: unknown }) => __esri.Geometry,
      new (properties: { wkid: number }) => __esri.SpatialReference
    ];
    const source = new SpatialReference({ wkid });
    const projected = await geometryUtils.projectToSpatialReference(
      corners.map(([x, y]) => new Point({ x, y, spatialReference: source })),
      new SpatialReference({ wkid: 4326 })
    );
    const geographic = projected.map(point => {
      const { x, y } = point as __esri.Geometry & { x?: number; y?: number };
      return [x, y];
    });
    if (geographic.some(([lng, lat]) => !Number.isFinite(lng) || !Number.isFinite(lat))) {
      return undefined;
    }
    return GeoQuad.fromArray(geographic as number[][]);
  } catch {
    return undefined;
  }
}

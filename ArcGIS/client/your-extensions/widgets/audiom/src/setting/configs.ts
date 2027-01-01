import type { ValidityResult } from 'jimu-ui'
import type { React, ImmutableObject } from 'jimu-core'
import { MapType } from '@xrnavigation/audiom-embedder/dist/AudiomSource'
import { StepSizeUnit } from '@xrnavigation/audiom-embedder/dist/StepSize'
import { VisualStyle } from '@xrnavigation/audiom-embedder/dist/AudiomEmbedConfig'
import { VisualBaseLayerType } from '../../../../shared/audiom-client/AudiomEmbedConfig'
import { FieldType, FilterType } from './enums'
import type { LockableFieldName } from './configKeys'
import { DEFAULT_ASSET_BASE_URL, RuntimeLocation } from './runtimeLocation'

/**
 * Centralized default configuration values for the Audiom widget.
 * Use these constants throughout the codebase to ensure consistency.
 */

/** Map Type select options - shared between SourceConfigList and SourceConfigCard */
export const MAP_TYPE_OPTIONS = [
  { label: 'Indoor', value: MapType.Indoor },
  { label: 'Heatmap', value: MapType.Heatmap },
  { label: 'Travel', value: MapType.Travel }
] as const

export const DEFAULT_CONFIG = {
  baseUrl: 'https://audiom-staging.herokuapp.com',
  stepSize: 1,
  stepSizeUnit: StepSizeUnit.Meters,
  showVisualMap: true,
  showHeading: false,
  showMapControls: true,
  showMapLabels: true,
  zoom: 10,
  heading: 3,
  useExistingMap: true,
  centerLatitude: 0,
  centerLongitude: 0,
  sourceConfigs: [] as ISourceConfig[],
  titleLocked: true,
  centerLatitudeLocked: true,
  centerLongitudeLocked: true,
  zoomLocked: true,
  runtimeLocation: RuntimeLocation.Standalone,
  assetBaseUrl: DEFAULT_ASSET_BASE_URL,
} as const satisfies Partial<IAudiomConfig>

export const DEFAULT_SOURCE_CONFIG: ISourceConfig = {
  source: undefined,
  name: undefined,
  sourceUrl: undefined,
  rulesFileUrl: undefined,
  mapType: MapType.Indoor,
  filters: [],
  filtersLocked: true,
  enabled: true,
  locked: true
}

export const DEFAULT_FILTER_CONFIG: IFilterConfig = {
  expression: '',
  locked: true
}

export interface IVisualBaseLayerConfig {
  /** URL for the visual base layer image overlay */
  url: string

  /**
   * Source kind. Defaults to Image for backward compatibility.
   * Set from the URL when the user enters one: ImageServer URLs become image
   * server layers, and any other valid URL becomes a static image.
   */
  type?: VisualBaseLayerType;

  /** Serialized GeoQuad position string: "[[lng,lat],[lng,lat],[lng,lat],[lng,lat]]" */
  position?: string

  /** Whether the visual base layer is visible. Defaults to true. */
  visible?: boolean

  /**
   * Display name. A new valid URL refreshes this from the URL whether or not
   * the field is locked. While unlocked, it can also be edited manually.
   */
  layerName?: string

  /**
   * When locked (the default), the layer name follows the URL and cannot be edited.
   * Missing means locked, matching `DEFAULT_VISUAL_BASE_LAYER`.
   */
  layerNameLocked?: boolean

  /**
   * Set when this image-server layer was imported from the map. Map sync adds,
   * updates, and removes these entries. Missing means the layer was added by hand.
   */
  fromMap?: boolean

  /**
   * exportImage parameters copied from the live imagery layer. The embed sends
   * them with every view export so a renderer or mosaic rule survives zoom.
   */
  exportParams?: Record<string, string>
}

/** Locked unless the layer was explicitly unlocked. */
export function isVisualBaseLayerNameLocked(layer: { layerNameLocked?: boolean } | null | undefined): boolean {
  return layer?.layerNameLocked !== false
}

export const DEFAULT_VISUAL_BASE_LAYER: IVisualBaseLayerConfig = {
  url: '',
  type: VisualBaseLayerType.Image,
  position: undefined,
  visible: true,
  layerName: '',
  layerNameLocked: true,
}

export interface CoordinatePairFieldConfig {
  /** Config key for the longitude value (FieldConfig.key is used for latitude) */
  lngKey: keyof IAudiomConfig
  /** Label for the latitude field (default: "Lat") */
  latLabel?: string
  /** Label for the longitude field (default: "Lng") */
  lngLabel?: string
  /** Lockable field name for latitude */
  latLockableFieldName?: LockableFieldName
  /** Lockable field name for longitude */
  lngLockableFieldName?: LockableFieldName
  /** Compact mode for tighter spacing */
  compact?: boolean
}

export interface FieldConfig {
  key: string
  label: string
  type: FieldType
  placeholder?: string
  min?: number
  max?: number
  defaultValue?: string | number | boolean
  showWhen?: (config: IAudiomConfig) => boolean
  enumOptions?: Array<{ label: string; value: string }>
  showCopyButton?: boolean
  /** Validation function called on blur/accept. Returns ValidityResult with valid flag and optional error message. */
  validateOnAccept?: (value: string | number) => ValidityResult
  /** Optional callback to render additional content after this field */
  renderAfter?: () => React.ReactElement
  /** Optional callback to render custom field content (used with FieldType.Custom) */
  renderCustom?: () => React.ReactElement
  /** If true, this field supports lock/unlock for map sync */
  lockable?: boolean
  /** The LockableFieldName for this field (required if lockable is true) */
  lockableFieldName?: LockableFieldName
  /** Config for CoordinatePair fields (only used with FieldType.CoordinatePair) */
  coordinatePair?: CoordinatePairFieldConfig
}

export interface IFilterConfig {
  /** The filter expression (SQL WHERE clause or ISO 8601 time extent) */
  expression: string
  /** Filter type: 'where' for definition expression, 'when' for time extent */
  filterType?: FilterType
  /** When locked (default), syncs from map. When unlocked, user-controlled. */
  locked?: boolean
  /** Whether this filter originated from the map (vs. user-added). Only map filters show lock icons. */
  fromMap?: boolean
  /** Original map expression, used for comparison and reset on re-lock. Only set for fromMap filters. */
  mapExpression?: string
  /** Original map filter type, used for reset on re-lock. Only set for fromMap filters. */
  mapFilterType?: FilterType
}

export interface ISourceConfig {
  source?: string
  name?: string
  sourceUrl?: string
  rulesFileUrl?: string
  mapType?: MapType
  filters?: IFilterConfig[]  // List of filter expressions for this source
  filtersLocked?: boolean  // When locked (default), syncs filters from map. When unlocked, allows add/remove.
  enabled?: boolean
  locked?: boolean  // When locked (default), syncs with map. When unlocked, uses manual enabled state.
}

export interface IAudiomConfig {
  apiKey?: string
  baseUrl?: string
  heading?:  1 | 2 | 3 | 4 | 5 | 6;
  title?: string
  titleLocked?: boolean  // When locked (default), syncs with map title. When unlocked, uses manual title.
  stepSize?: number
  stepSizeUnit?: StepSizeUnit
  showVisualMap?: boolean
  showHeading?: boolean
  /** Bundled mode. Zoom, compass, fullscreen, and center controls. */
  showMapControls?: boolean
  /** Bundled mode. Room-name text drawn over the map. Absent means shown. */
  showMapLabels?: boolean
  soundpackUrl?: string
  visualBaseLayers?: IVisualBaseLayerConfig[]
  visualStyle?: VisualStyle
  sourceConfigs?: ISourceConfig[]
  centerLatitude?: number
  centerLatitudeLocked?: boolean  // When locked (default), syncs with map. When unlocked, uses manual value.
  centerLongitude?: number
  centerLongitudeLocked?: boolean  // When locked (default), syncs with map. When unlocked, uses manual value.
  zoom?: number
  zoomLocked?: boolean  // When locked (default), syncs with map. When unlocked, uses manual value.
  useExistingMap?: boolean
  existingMapId?: string
  /** Portal item id of the web map or web scene Bundled mode draws itself. */
  mapItemId?: string
  /**
   * Item id whose center and zoom are stored here. Empty means a new
   * selection has not been read yet. Absent on older saves: that center
   * belongs to mapItemId.
   */
  viewpointItemId?: string
  /** Absent on configs saved before integrated modes. Those load as legacy. */
  runtimeLocation?: RuntimeLocation
  /** Bundled mode only. Ignored, not deleted, in the other modes. */
  assetBaseUrl?: string
}

/**
 * Type-safe wrapper around `ImmutableObject.set()`.
 */
export function setConfigValue<K extends keyof IAudiomConfig>(
  config: ImmutableObject<IAudiomConfig>,
  key: K,
  value: IAudiomConfig[K]
): ImmutableObject<IAudiomConfig> {
  return config.set(key, value)
}

/**
 * Deep-copy an Experience Builder config into a plain object.
 *
 * Spreading an Immutable record only copies the top level, so nested values
 * such as `visualBaseLayers` stay Immutable. Those records are truthy objects
 * whose `toString()` is "[object Object]".
 */
export function toMutableConfig(config: ImmutableObject<IAudiomConfig>): IAudiomConfig {
  return config.asMutable({ deep: true })
}

/**
 * Type-safe config value accessor with default fallback.
 * Eliminates repetitive `config?.[key] ?? DEFAULT_CONFIG[key]` patterns.
 * 
 * @param config - The current widget configuration
 * @param key - The configuration key to access
 * @returns The config value or its default from DEFAULT_CONFIG
 * 
 * @example
 * const zoom = getConfigValue(config, 'zoom') // number
 * const sources = getConfigValue(config, 'sourceConfigs') // ISourceConfig[]
 */
export function getConfigValue<K extends keyof typeof DEFAULT_CONFIG>(
  config: IAudiomConfig | undefined,
  key: K
): (typeof DEFAULT_CONFIG)[K] {
  if (config && key in config && config[key as keyof IAudiomConfig] !== undefined) {
    return config[key as keyof IAudiomConfig] as (typeof DEFAULT_CONFIG)[K]
  }
  return DEFAULT_CONFIG[key]
}

/**
 * Type-safe source config value accessor with default fallback.
 * Eliminates repetitive `source?.[key] ?? DEFAULT_SOURCE_CONFIG[key]` patterns.
 * 
 * @param source - The source configuration
 * @param key - The source config key to access
 * @returns The source config value or its default from DEFAULT_SOURCE_CONFIG
 * 
 * @example
 * const mapType = getSourceConfigValue(source, 'mapType') // MapType
 * const enabled = getSourceConfigValue(source, 'enabled') // boolean
 */
export function getSourceConfigValue<K extends keyof ISourceConfig>(
  source: ISourceConfig | undefined,
  key: K
): ISourceConfig[K] {
  if (source && key in source && source[key] !== undefined) {
    return source[key]
  }
  return DEFAULT_SOURCE_CONFIG[key]
}

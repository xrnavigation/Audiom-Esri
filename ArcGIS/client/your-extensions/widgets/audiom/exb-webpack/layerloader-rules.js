/**
 * Widget stand-in for the layerloader package entry.
 *
 * The browser barrel statically imports OSM and GTFS. Those files import
 * node: schemes and named Turf exports that this webpack cannot parse.
 * The runtime package only needs the rules evaluator and the statistic
 * field rule a host's field catalog goes through.
 */
export { createEvaluator } from '@xrnavigation/layerloader/rules/mapboxRuleProcessor'
export { materializeRuntimeRuleSet } from '@xrnavigation/layerloader/rules/materializeRuntimeRuleSet'
export { detectStatisticFields } from '@xrnavigation/layerloader/esriStatisticFields'

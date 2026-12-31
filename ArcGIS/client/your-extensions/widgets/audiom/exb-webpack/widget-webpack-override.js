/**
 * Audiom webpack overlay for Experience Builder.
 *
 * Edit this file. Do not edit ArcGIS/client/webpack/widget-webpack-override.js.
 * That copy is gitignored and setup_arcgis.py replaces it from here after
 * every Experience Builder extract. Paths below are relative to client/webpack,
 * which is where this file runs.
 *
 * The widget runs the published @xrnavigation/audiom-runtime package and
 * @xrnavigation/audiom-embedder. `npm ci` installs both into
 * widgets/audiom/node_modules.
 */
const fs = require('fs')
const path = require('path')
const { createRequire } = require('module')
const webpack = require('webpack')

const WIDGET_ROOT = path.resolve(__dirname, '../your-extensions/widgets/audiom')
const widgetModules = path.join(WIDGET_ROOT, 'node_modules')
const hostJsxRuntime = path.join(__dirname, 'host-jsx-runtime.js')
// Resolved beside its source so its own imports find the widget's packages.
const layerloaderRules = path.join(WIDGET_ROOT, 'exb-webpack', 'layerloader-rules.js')
const browserFetch = path.join(WIDGET_ROOT, 'exb-webpack', 'browser-fetch.js')
// The widget and everything it installs. Plain CSS in the runtime package is
// already compiled into its modules, so no stylesheet rule is needed here.
const WIDGET_CODE = /widgets[\\/]audiom[\\/].+\.[cm]?[jt]sx?$/

if (!fs.existsSync(path.join(widgetModules, '@xrnavigation', 'audiom-runtime', 'package.json'))) {
  throw new Error(
    'The Audiom runtime package is not installed: ' + widgetModules +
    '. Run npm ci in ArcGIS/client/your-extensions/widgets/audiom.'
  )
}

if (!fs.existsSync(path.join(widgetModules, '@xrnavigation', 'audiom-embedder', 'package.json'))) {
  throw new Error(
    'The Audiom embedder package is not installed: ' + widgetModules +
    '. Run npm ci in ArcGIS/client/your-extensions/widgets/audiom.'
  )
}

console.log('Audiom webpack overlay')
console.log('  widget packages:', widgetModules)

function packageNameOf (request) {
  const parts = request.split('/')
  return request.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
}

/** pnpm keeps transitive packages in .pnpm and does not hoist them. */
function pnpmPackageRoot (packageName) {
  const store = path.join(widgetModules, '.pnpm')
  if (!fs.existsSync(store)) return null
  const prefix = packageName.replace('/', '+') + '@'
  const matches = fs.readdirSync(store).filter((name) => name.startsWith(prefix))
  for (const name of matches) {
    const root = path.join(store, name, 'node_modules', packageName)
    if (fs.existsSync(path.join(root, 'package.json'))) return root
  }
  return null
}

function resolveInstalled (request) {
  const hoisted = path.join(widgetModules, request)
  if (fs.existsSync(hoisted)) return hoisted
  const packageName = packageNameOf(request)
  const relative = request.slice(packageName.length + 1)
  const root = pnpmPackageRoot(packageName)
  if (root && relative) {
    try {
      return createRequire(path.join(root, 'package.json')).resolve('./' + relative)
    } catch (err) {
      // This store entry does not contain the file. Try the runtime walk below.
    }
  } else if (root) {
    return root
  }
  const runtimePkg = path.join(widgetModules, '@xrnavigation', 'audiom-runtime', 'package.json')
  if (!fs.existsSync(runtimePkg)) return null
  try {
    return createRequire(runtimePkg).resolve(request)
  } catch (err) {
    return null
  }
}

/** Alias a package file. `$` keeps a file target from swallowing subpath requests. */
function aliasInstalled (aliases, request, lookup) {
  const target = resolveInstalled(lookup || request)
  if (target) aliases[request + '$'] = target
}

/** Alias a package directory inside the widget's node_modules, when it is installed. */
function widgetPackage (aliases, request, relative) {
  const target = path.join(widgetModules, relative)
  if (fs.existsSync(target)) aliases[request] = target
}

function directoryHasFiles (dir) {
  if (!fs.existsSync(dir)) return false
  return fs.readdirSync(dir, { withFileTypes: true }).some((entry) => {
    const child = path.join(dir, entry.name)
    return entry.isFile() || (entry.isDirectory() && directoryHasFiles(child))
  })
}

function ignoreEmptyWidgetDistCopy (config) {
  const distDir = path.join(WIDGET_ROOT, 'dist')
  if (directoryHasFiles(distDir)) return
  for (const plugin of config.plugins || []) {
    if (!plugin || !Array.isArray(plugin.patterns)) continue
    for (const pattern of plugin.patterns) {
      if (pattern && typeof pattern.from === 'string' && path.resolve(pattern.from) === distDir) {
        pattern.noErrorOnMissing = true
      }
    }
  }
}

function widgetBundle(outputPath) {
  return path.join(outputPath, 'widgets', 'audiom', 'dist', 'runtime', 'widget.js')
}

/** A real widget bundle is several megabytes. A missing-module stub is not. */
const MIN_LOADABLE_BUNDLE_BYTES = 5 * 1024 * 1024
const BUNDLE_SCAN_CHUNK_BYTES = 256 * 1024
const MISSING_RUNTIME = "Cannot find module '@xrnavigation/audiom-runtime"
/** The published catalog copies a filter set. A newer world no longer has that set. */
const OLD_FILTER_LOOP = 'for (const filter of filters) this.filters.add(filter)'
/** The current catalog stores the map judge instead of copying a filter set. */
const NEW_JUDGE_ASSIGN = 'this.judge = judge'

function runtimePackageRoot() {
  return fs.realpathSync(path.join(widgetModules, '@xrnavigation', 'audiom-runtime'))
}

function timestampFiles(stamps) {
  if (!stamps) return []
  if (typeof stamps.keys === 'function') return [...stamps.keys()]
  return Object.keys(stamps)
}

/** True when `file` is the linked runtime, including through a junction. */
function underRuntimeRoot(file, root) {
  const prefix = root.endsWith(path.sep) ? root : root + path.sep
  const resolved = path.resolve(file)
  if (resolved === root || resolved.startsWith(prefix)) return true
  try {
    const real = fs.realpathSync(file)
    return real === root || real.startsWith(prefix)
  } catch (err) {
    return false
  }
}

/**
 * Runtime files the watch still has open that are not the linked package.
 * A file: link can move off the pnpm store while those store files stay
 * cached, because their bytes did not change.
 */
function foreignRuntimeFiles(files, root) {
  const foreign = []
  for (const file of files || []) {
    if (typeof file !== 'string' || !RUNTIME_SNAPSHOT.test(file)) continue
    if (!underRuntimeRoot(file, root)) foreign.push(file)
  }
  return foreign
}

/** Path of the same file under the linked runtime, or null. */
function remapRuntime(resource, root) {
  const match = String(resource).match(/^(.*[\\/]@xrnavigation[\\/]audiom-runtime[\\/])(.*)$/i)
  if (!match) return null
  return path.join(root, match[2])
}

function replacePath(value, from, to) {
  if (typeof value !== 'string' || !from) return value
  const forward = from.replace(/\\/g, '/')
  const back = from.replace(/\//g, '\\')
  return value.split(from).join(to).split(forward).join(to).split(back).join(to)
}

/** Point a resolved runtime file at the linked package. Returns true when it changed. */
function rewriteRuntimeResource(createData, root) {
  const resource = createData && createData.resource
  if (!resource || !RUNTIME_SNAPSHOT.test(resource) || underRuntimeRoot(resource, root)) return false
  const remapped = remapRuntime(resource, root)
  if (!remapped || !fs.existsSync(remapped)) return false
  createData.resource = remapped
  createData.context = path.dirname(remapped)
  createData.request = replacePath(createData.request, resource, remapped)
  createData.userRequest = replacePath(createData.userRequest, resource, remapped)
  return true
}

/** The old catalog loop and the new judge assignment cannot share one bundle. */
function runtimeCopiesConflict(text) {
  return text.includes(OLD_FILTER_LOOP) && text.includes(NEW_JUDGE_ASSIGN)
}

/**
 * Why a widget bundle must not replace the working one.
 * `mixed` is the soundpack crash: the old catalog iterates a filter set the
 * new world no longer has.
 */
function bundleProblem(file) {
  if (!fs.existsSync(file)) return 'missing'
  const stat = fs.statSync(file)
  if (stat.size < MIN_LOADABLE_BUNDLE_BYTES) return 'small'
  const fd = fs.openSync(file, 'r')
  try {
    const chunk = Buffer.alloc(BUNDLE_SCAN_CHUNK_BYTES)
    const overlap = Math.max(OLD_FILTER_LOOP.length, NEW_JUDGE_ASSIGN.length, MISSING_RUNTIME.length) - 1
    let offset = 0
    let carry = ''
    let oldCatalog = false
    let newJudge = false
    while (offset < stat.size) {
      const read = fs.readSync(fd, chunk, 0, chunk.length, offset)
      if (read <= 0) break
      const text = carry + chunk.toString('utf8', 0, read)
      if (text.includes('webpackMissingModule') || text.includes(MISSING_RUNTIME)) return 'missing-runtime'
      if (!oldCatalog && text.includes(OLD_FILTER_LOOP)) oldCatalog = true
      if (!newJudge && text.includes(NEW_JUDGE_ASSIGN)) newJudge = true
      if (oldCatalog && newJudge) return 'mixed'
      carry = text.slice(-overlap)
      offset += read
    }
    return null
  } finally {
    fs.closeSync(fd)
  }
}

/** A compile that could not see the runtime must not replace the working widget. */
function bundleIsLoadable(file) {
  return bundleProblem(file) == null
}

/**
 * Drop a cached runtime that is not the linked package, and send any later
 * resolve there. Otherwise the watch compiles the new world beside the old
 * catalog, and a soundpack load throws "filters is not iterable".
 */
function dropStaleRuntime(compiler, root, callback) {
  const foreign = foreignRuntimeFiles(timestampFiles(compiler.fileTimestamps), root)
  if (!foreign.length) return callback()
  console.error(
    'Audiom webpack: dropping ' + foreign.length +
    ' file(s) from a previous runtime copy so the soundpack catalog matches the world.'
  )
  if (!compiler.cache || typeof compiler.cache.shutdown !== 'function') return callback()
  compiler.cache.shutdown(callback)
}

function oneRuntimeCopy(config) {
  config.plugins = (config.plugins || []).concat([{
    apply(compiler) {
      compiler.hooks.watchRun.tapAsync('AudiomOneRuntime', (comp, callback) => {
        let root
        try {
          root = runtimePackageRoot()
        } catch (err) {
          return callback()
        }
        dropStaleRuntime(comp, root, callback)
      })
      compiler.hooks.normalModuleFactory.tap('AudiomOneRuntime', (nmf) => {
        nmf.hooks.afterResolve.tap('AudiomOneRuntime', (resolveData) => {
          if (!resolveData || !resolveData.createData) return
          let root
          try {
            root = runtimePackageRoot()
          } catch (err) {
            return
          }
          rewriteRuntimeResource(resolveData.createData, root)
        })
      })
    }
  }])
}

function keepLastGoodWidget(config) {
  config.plugins = (config.plugins || []).concat([{
    apply(compiler) {
      const backupOf = (file) => file + '.last-good'
      const remember = (file) => {
        if (!bundleIsLoadable(file)) return
        fs.copyFileSync(file, backupOf(file))
      }
      compiler.hooks.watchRun.tap('AudiomKeepWidget', () => {
        if (compiler.outputPath) remember(widgetBundle(compiler.outputPath))
      })
      compiler.hooks.beforeRun.tap('AudiomKeepWidget', () => {
        if (compiler.outputPath) remember(widgetBundle(compiler.outputPath))
      })
      compiler.hooks.afterEmit.tap('AudiomKeepWidget', () => {
        if (!compiler.outputPath) return
        const file = widgetBundle(compiler.outputPath)
        const backup = backupOf(file)
        const problem = bundleProblem(file)
        if (!problem) {
          fs.copyFileSync(file, backup)
          return
        }
        if (!fs.existsSync(backup)) return
        fs.copyFileSync(backup, file)
        const why = problem === 'mixed'
          ? 'This compile mixed two runtime copies, so a soundpack load would throw "filters is not iterable".'
          : 'This compile could not load the runtime package.'
        console.error('Audiom webpack: kept the last good widget. ' + why)
      })
    }
  }])
}

function aliasAudiomRuntime (config) {
  if (!config.resolve) config.resolve = {}
  const aliases = {
    // The runtime imports the layerloader package entry. The browser barrel
    // statically imports OSM and GTFS, which this webpack cannot parse; the
    // runtime only needs the rules evaluator.
    '@xrnavigation/layerloader$': layerloaderRules,
    // Prebuilt packages (Ariakit, the runtime) import react/jsx-runtime by path.
    // Do not externalize that request to jimu-core/react: that build has no
    // jsx export. Do not bundle a second jsx-runtime either. Exact ($) and
    // prefix both, so a fully specified request cannot miss the shim.
    'react/jsx-runtime$': hostJsxRuntime,
    'react/jsx-dev-runtime$': hostJsxRuntime,
    'react/jsx-runtime': hostJsxRuntime,
    'react/jsx-dev-runtime': hostJsxRuntime
  }
  // Markdown's debug helper otherwise resolves the Node build (tty, util, os).
  // pnpm does not hoist these next to the widget, so a plain node_modules path misses.
  aliasInstalled(aliases, 'debug', 'debug/src/browser.js')
  aliasInstalled(aliases, 'supports-color', 'supports-color/browser.js')
  // The shim imports these subpaths. They are not linked at the widget root.
  aliasInstalled(aliases, '@xrnavigation/layerloader/rules/mapboxRuleProcessor', '@xrnavigation/layerloader/dist/rules/mapboxRuleProcessor.js')
  aliasInstalled(aliases, '@xrnavigation/layerloader/rules/materializeRuntimeRuleSet', '@xrnavigation/layerloader/dist/rules/materializeRuntimeRuleSet.js')
  aliasInstalled(aliases, '@xrnavigation/layerloader/esriStatisticFields', '@xrnavigation/layerloader/dist/esriStatisticFields.js')
  // The runtime export is import-only. This webpack resolves the widget as
  // require, which then finds no target and emits "Cannot find module".
  const runtimeDist = path.join(widgetModules, '@xrnavigation', 'audiom-runtime', 'dist')
  for (const entry of ['in-process', 'labels', 'contract', 'index']) {
    const file = path.join(runtimeDist, entry + '.js')
    if (fs.existsSync(file)) aliases['@xrnavigation/audiom-runtime/' + entry + '$'] = file
  }
  // npm leaves empty node_modules/@turf folders inside turf packages. Webpack
  // stops there instead of using the hoisted package, then fails opening a
  // nested @turf/meta that was never installed.
  widgetPackage(aliases, '@turf', '@turf')
  // The OSM loader requires node-fetch, which imports node: schemes this
  // webpack cannot read. The page already has fetch.
  aliases['node-fetch'] = browserFetch
  aliases['node-fetch$'] = browserFetch
  config.resolve.alias = Object.assign({}, config.resolve.alias, aliases)
  watchRuntimePackage(config)
  const extensions = config.resolve.extensions || []
  if (!extensions.includes('.ts')) {
    config.resolve.extensions = ['.ts', '.tsx'].concat(extensions)
  }
  config.plugins = (config.plugins || []).concat([
    new webpack.NormalModuleReplacementPlugin(
      /^(?:.*[\\/])?react[\\/]jsx(-dev)?-runtime(\.js)?$/,
      (resource) => {
        if (!resource.request || resource.request.indexOf('host-jsx-runtime') !== -1) return
        resource.request = hostJsxRuntime
      }
    )
  ])
  // hls.js is an optional cacophony import. The widget does not play HLS.
  // One function, not an array concat: a later external that claims
  // react/jsx-runtime turns jsx into "not a function" and the builder
  // retries the widget until the tab freezes.
  const previousExternals = config.externals
  config.externals = [
    function (ctx, callback) {
      const request = ctx && ctx.request
      if (request === 'hls.js' || request === 'maplibre-gl' || request === 'next' || request === 'next/router') {
        return callback(null, 'commonjs ' + request)
      }
      if (typeof request === 'string' && request.startsWith('node:')) {
        return callback(null, 'var {}')
      }
      if (request === 'react/jsx-runtime' || request === 'react/jsx-dev-runtime' ||
          request === 'react/jsx-runtime.js' || request === 'react/jsx-dev-runtime.js') {
        return callback()
      }
      const finish = (err, result) => {
        if (err || result !== undefined) return callback(err, result)
        // The runtime mounts its viewer with react-dom/client. A release that
        // does not externalize that request (1.18 and older externalize only
        // react, react-dom and react-dom/server) would bundle the react-dom
        // npm installed as the runtime's peer: a second React DOM beside the
        // host's React. React 18's react-dom has createRoot itself.
        if (request === 'react-dom/client') return callback(null, 'system jimu-core/react-dom')
        callback()
      }
      if (typeof previousExternals === 'function') return previousExternals(ctx, finish)
      if (Array.isArray(previousExternals)) {
        let index = 0
        const next = () => {
          if (index >= previousExternals.length) return finish()
          const item = previousExternals[index++]
          if (typeof item !== 'function') return next()
          item(ctx, (err, result) => {
            if (err || result !== undefined) return finish(err, result)
            next()
          })
        }
        return next()
      }
      finish()
    }
  ]
  config.module = config.module || {}
  const rules = config.module.rules || []
  config.module.rules = rules.concat([
    {
      // Webpack treats new URL(request, import.meta.url) as a dependency. The
      // DotPad SDK builds those URLs at runtime for optional liblouis files.
      // parser.url is the supported switch that leaves the calls alone.
      test: /[\\/]dotpad[\\/]DotPadSDK-3\.0\.2\.js$/,
      parser: {
        url: false
      }
    }
  ])
  // Dynamic import() writes widgets/chunks/*.js and loads them from
  // jimuConfig.baseUrl. A widget registered from
  // esri.xrnavigation.io/builder-versions/<version>/audiom/ is not under
  // /widgets/, so Experience Builder never retargets that public path.
  // Enterprise then 404s the audio engine and other lazy chunks. The
  // published build inlines those imports. Development does not: one inlined
  // program is large enough to freeze the builder tab while the widget loads.
  // Local chunks are served from this client.
  ignoreEmptyWidgetDistCopy(config)
  keepLastGoodWidget(config)
  oneRuntimeCopy(config)
  if (process.env.NODE_ENV !== 'development' && webpackSupportsEagerImports()) {
    config.module.rules.push({
      test: WIDGET_CODE,
      // Rule parser options are the parser's own options, not a map keyed
      // by module type. Nesting this under `javascript` left import() lazy,
      // so Enterprise still requested widgets/chunks from the portal.
      parser: {
        dynamicImportMode: 'eager'
      }
    })
  }
}

function webpackSupportsEagerImports () {
  return webpackSchemaIncludes('"dynamicImportMode"', 'dynamicImportMode')
}

/** unmanagedPaths is not in the snapshot schema Experience Builder 1.12–1.14 validate. */
function webpackSupportsUnmanagedPaths () {
  return webpackSchemaIncludes('"unmanagedPaths"', 'unmanagedPaths')
}

function webpackSchemaIncludes (schemaToken, checkToken) {
  try {
    const dir = path.dirname(require.resolve('webpack/package.json'))
    const schema = path.join(dir, 'schemas', 'WebpackOptions.json')
    if (fs.existsSync(schema)) {
      return fs.readFileSync(schema, 'utf8').includes(schemaToken)
    }
    const check = path.join(dir, 'schemas', 'WebpackOptions.check.js')
    return fs.existsSync(check) && fs.readFileSync(check, 'utf8').includes(checkToken)
  } catch (err) {
    return false
  }
}

const RUNTIME_SNAPSHOT = /[\\/]@xrnavigation[\\/]audiom-runtime[\\/]/
// A later node_modules segment, as in a pnpm path, must not keep the package managed.
const MANAGED_EXCEPT_RUNTIME = /[\\/]node_modules[\\/](?!.*@xrnavigation[\\/]audiom-runtime[\\/])/

function coversNodeModules (pattern) {
  if (pattern instanceof RegExp) return pattern.source.includes('node_modules')
  return typeof pattern === 'string' && pattern.split(/[/\\]/).includes('node_modules')
}

/**
 * node_modules is immutable during watch. The runtime is a local package, so a
 * rebuild of its dist must invalidate this compilation. 1.12–1.14 reject
 * unmanagedPaths, so those builds leave the package out of managedPaths.
 */
function watchRuntimePackage (config, supportsUnmanaged) {
  config.snapshot = config.snapshot || {}
  const useUnmanaged = supportsUnmanaged === undefined
    ? webpackSupportsUnmanagedPaths()
    : supportsUnmanaged
  if (useUnmanaged) {
    const unmanaged = Array.isArray(config.snapshot.unmanagedPaths)
      ? config.snapshot.unmanagedPaths.slice()
      : []
    unmanaged.push(RUNTIME_SNAPSHOT)
    config.snapshot.unmanagedPaths = unmanaged
    return
  }
  const managed = (Array.isArray(config.snapshot.managedPaths) ? config.snapshot.managedPaths : [])
    .filter((pattern) => !coversNodeModules(pattern))
  managed.push(MANAGED_EXCEPT_RUNTIME)
  config.snapshot.managedPaths = managed
}

function overlay (webpackConfigs) {
  // 1.16+ passes the array from getWidgetsWebpackConfigs. 1.12–1.15 pass
  // the single object from getWidgetsWebpackConfig.
  const configs = Array.isArray(webpackConfigs) ? webpackConfigs : [webpackConfigs]
  configs.forEach((config) => {
    if (config && typeof config === 'object') aliasAudiomRuntime(config)
  })
  return webpackConfigs
}

overlay.foreignRuntimeFiles = foreignRuntimeFiles
overlay.remapRuntime = remapRuntime
overlay.rewriteRuntimeResource = rewriteRuntimeResource
overlay.runtimeCopiesConflict = runtimeCopiesConflict
overlay.dropStaleRuntime = dropStaleRuntime
overlay.bundleProblem = bundleProblem
overlay.watchRuntimePackage = watchRuntimePackage
module.exports = overlay

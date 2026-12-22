// Browser stand-in for node-fetch. The OSM loader requires it, and the
// widget has no Node builtins. The page already has fetch.
function fetchImpl(url, options) {
  return globalThis.fetch(url, options)
}
fetchImpl.default = fetchImpl
fetchImpl.Response = globalThis.Response
fetchImpl.Headers = globalThis.Headers
fetchImpl.Request = globalThis.Request
module.exports = fetchImpl

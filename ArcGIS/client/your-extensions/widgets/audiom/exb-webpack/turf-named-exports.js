/**
 * Turf packages publish `export default function name`. Runtime 0.3.12 imports
 * the name (`import { destination } from '@turf/destination'`). Experience
 * Builder 1.12–1.20 resolve the package to a build whose only export is
 * `default`, and that is a compile error. The default function binding is the
 * name, so publishing it as a named export makes the import resolve.
 */
function addNamedDefault(source) {
  const esm = new Set()
  const cjs = new Set()
  for (const match of source.matchAll(/export default function ([A-Za-z_$][\w$]*)/g)) {
    esm.add(match[1])
  }
  // @turf/bbox publishes `function bbox` and then `export default bbox`.
  for (const match of source.matchAll(/export default ([A-Za-z_$][\w$]*)\s*;/g)) {
    if (match[1] !== 'function' && match[1] !== 'class') esm.add(match[1])
  }
  for (const match of source.matchAll(/exports\.default = ([A-Za-z_$][\w$]*);/g)) {
    cjs.add(match[1])
  }
  let extra = ''
  for (const name of esm) {
    if (new RegExp('export\\s*\\{[^}]*\\b' + name + '\\b').test(source)) continue
    extra += 'export { ' + name + ' };\n'
  }
  if (!source.includes('export default')) {
    for (const name of cjs) {
      if (source.includes('exports.' + name + ' =')) continue
      extra += 'exports.' + name + ' = ' + name + ';\n'
    }
  }
  return extra ? source + '\n' + extra : source
}

module.exports = function (source) {
  return addNamedDefault(String(source))
}
module.exports.addNamedDefault = addNamedDefault

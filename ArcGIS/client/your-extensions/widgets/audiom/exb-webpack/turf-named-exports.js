/**
 * Turf packages publish `export default function name`. Runtime 0.3.12 imports
 * the name (`import { destination } from '@turf/destination'`). Experience
 * Builder 1.12–1.20 resolve the package to a build whose only export is
 * `default`, and that is a compile error. The default function binding is the
 * name, so publishing it as a named export makes the import resolve.
 */
function addNamedDefault(source) {
  const names = new Set()
  const patterns = [
    /export default function ([A-Za-z_$][\w$]*)/g,
    /exports\.default = ([A-Za-z_$][\w$]*);/g
  ]
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) names.add(match[1])
  }
  let extra = ''
  for (const name of names) {
    if (new RegExp('export\\s*\\{[^}]*\\b' + name + '\\b').test(source)) continue
    if (source.includes('exports.' + name + ' =')) continue
    if (source.includes('export default function ' + name)) {
      extra += 'export { ' + name + ' };\n'
    } else if (source.includes('exports.default = ' + name)) {
      extra += 'exports.' + name + ' = ' + name + ';\n'
    }
  }
  return extra ? source + '\n' + extra : source
}

module.exports = function (source) {
  return addNamedDefault(String(source))
}
module.exports.addNamedDefault = addNamedDefault

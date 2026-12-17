/**
 * The widget's screen-reader status: the map label (position, or the
 * bundled runtime's state), then what the runtime last reported. A runtime
 * error is both the label and the report; it is read once. A label that
 * already ends a sentence gets no second period.
 */
export function bundledStatusLine (label: string, runtimeStatus: string): string {
  if (!runtimeStatus || runtimeStatus === label) return label
  const head = label.replace(/[.\s]+$/, '')
  return `${head}. ${runtimeStatus}`
}

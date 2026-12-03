import {
  labelStyle,
  type LabelStyle,
  type LabelStyleMode
} from '../../../../../../../../Audiom-Front-End/src/runtime/labels'

/**
 * The label the embed would draw for these properties at this zoom.
 * Audiom-Front-End owns the label layers. This wrapper keeps the widget
 * call site stable when those layers move.
 */
export type EmbedLabelStyle = LabelStyle

export function embedLabelStyle (
  properties: Record<string, unknown>,
  zoom: number,
  mode: string
): EmbedLabelStyle | null {
  return labelStyle(properties, zoom, mode as LabelStyleMode)
}

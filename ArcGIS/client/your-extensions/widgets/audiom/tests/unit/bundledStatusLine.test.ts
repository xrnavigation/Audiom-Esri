import { bundledStatusLine } from '../../src/runtime/statusLine'

describe('the bundled widget status line', () => {
  it('reads an error once when the map label and the runtime report the same error', () => {
    const error = 'Audiom could not load sounds or initialize the map.'
    expect(bundledStatusLine(error, error)).toBe(error)
  })

  it('joins the label and the runtime status with one period', () => {
    expect(bundledStatusLine('Using the existing map (5 layers)', 'ready'))
      .toBe('Using the existing map (5 layers). ready')
    expect(bundledStatusLine('Heading 90 degrees.', 'Entered'))
      .toBe('Heading 90 degrees. Entered')
  })

  it('is the label alone with no runtime status', () => {
    expect(bundledStatusLine('Starting Audiom', '')).toBe('Starting Audiom')
  })
})

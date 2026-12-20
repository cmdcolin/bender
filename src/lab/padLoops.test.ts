import { expect, test } from 'vitest'

import { fitLap } from './padLoops.ts'

test('off the kit a move keeps its own length, with a seam', () => {
  expect(fitLap(1000, null)).toBe(1040)
})

test('on the kit a move lasts a whole number of beats, and never none', () => {
  expect(fitLap(1900, 500)).toBe(2000)
  expect(fitLap(2200, 500)).toBe(2000)
  expect(fitLap(100, 500)).toBe(500)
})

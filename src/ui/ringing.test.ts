import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { engine } from '../engine/engine.ts'
import { ringing, watchRinging } from './ringing.ts'

let off = () => {}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance'] })
  off = watchRinging()
})
afterEach(() => {
  engine.setDrumsPlaying(false)
  off()
  vi.useRealTimers()
})

const hear = (peak: number, ms = 1000) => {
  vi.advanceTimersByTime(ms)
  engine.meter.set({ ...engine.meter.get(), peak })
}
const run = () => {
  engine.setDrumsPlaying(true)
  hear(0.5)
  engine.setDrumsPlaying(false)
}

test('a board that keeps sounding after the stop is ringing until it runs again', () => {
  run()
  hear(0.5)
  expect(ringing.get()).toBe(false)
  hear(0.5)
  expect(ringing.get()).toBe(true)
  engine.setDrumsPlaying(true)
  expect(ringing.get()).toBe(false)
})

test('a tail that dies away is not, nor is a key played later', () => {
  run()
  hear(0.5)
  hear(0)
  for (let i = 0; i < 5; i++) hear(0.5)
  expect(ringing.get()).toBe(false)
})

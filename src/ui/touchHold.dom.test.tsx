// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, test } from 'vitest'

import { engine } from '../engine/engine.ts'
import './testDom.ts'
import { sliderFor } from './controls/index.ts'
import { ControlSlider } from './Slider.tsx'

beforeEach(() => {
  engine.set('chipLevel', 0.2)
  render(<ControlSlider def={sliderFor('chipLevel')} />)
})
const slider = () => screen.getByRole('slider')
const level = () => engine.controls.get().chipLevel
const touch = (x: number) => ({ pointerType: 'touch', clientX: x, clientY: 0 })

test('a touch the page scrolls with leaves the slider and the undo walk alone', () => {
  const steps = engine.history.get().past.length
  fireEvent.pointerDown(slider(), touch(100))
  fireEvent.change(slider(), { target: { value: '900' } })
  fireEvent.pointerCancel(slider(), touch(100))
  expect(level()).toBe(0.2)
  expect(engine.history.get().past).toHaveLength(steps)
})

test('a tap sets the slider as the finger lifts', () => {
  fireEvent.pointerDown(slider(), touch(100))
  fireEvent.change(slider(), { target: { value: '900' } })
  expect(level()).toBe(0.2)
  fireEvent.pointerUp(slider(), touch(100))
  expect(level()).toBeGreaterThan(0.5)
})

test('a slide along the track moves it under the finger', () => {
  fireEvent.pointerDown(slider(), touch(100))
  fireEvent.change(slider(), { target: { value: '500' } })
  fireEvent.pointerMove(slider(), touch(120))
  const at = level()
  expect(at).toBeGreaterThan(0.2)
  fireEvent.change(slider(), { target: { value: '900' } })
  expect(level()).toBeGreaterThan(at)
})

test('a mouse sets it at once', () => {
  fireEvent.pointerDown(slider(), { pointerType: 'mouse', clientX: 100 })
  fireEvent.change(slider(), { target: { value: '900' } })
  expect(level()).toBeGreaterThan(0.5)
})

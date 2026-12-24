// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'

import { pressesSpace } from './isTyping.ts'

// jsdom has no focus ring; every focused button reads as ringed, which is what
// Chrome says once a key is down.
const ringed = (el: Element) => {
  const real = el.matches.bind(el)
  vi.spyOn(el, 'matches').mockImplementation(
    s => s === ':focus-visible' || real(s),
  )
  return el
}

test('Space belongs to a button Tab reached, not to one a pointer pressed', () => {
  render(<button>roll</button>)
  const roll = ringed(screen.getByRole('button'))
  expect(pressesSpace(roll)).toBe(true)
  fireEvent.pointerDown(roll)
  expect(pressesSpace(roll)).toBe(false)
  expect(fireEvent.keyUp(roll, { key: ' ' })).toBe(false)
  fireEvent.keyDown(roll, { key: 'Tab' })
  expect(pressesSpace(roll)).toBe(true)
  expect(fireEvent.keyUp(roll, { key: ' ' })).toBe(true)
})

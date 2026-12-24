// @vitest-environment jsdom
import { act, fireEvent, render } from '@testing-library/react'
import { expect, test, vi } from 'vitest'

import { DEFAULT_CONTROLS } from '../controls.ts'
import { engine } from '../engine/engine.ts'
import { farBoard } from './farBoard.ts'
import { boardUrl, carryFar, farFromHash } from './share.ts'
import { useBoardUrl } from './useBoardUrl.ts'
import './testDom.ts'

// The address bar as the board. A hash arriving is a whole board arriving, and
// the only interesting half of that is what it says about the controls it does
// not name.

function Bar() {
  useBoardUrl()
  return null
}

const arrive = (hash: string) => {
  window.location.hash = hash
  act(() => {
    fireEvent(window, new Event('hashchange'))
  })
}

test('a link arriving replaces the board rather than editing it', () => {
  render(<Bar />)
  act(() => engine.set('dlyFb', 1.4))

  arrive('#set=combFb:0.9')
  expect(engine.controls.get().combFb).toBe(0.9)
  expect(engine.controls.get().dlyFb).toBe(DEFAULT_CONTROLS.dlyFb)
})

// A stock board writes no param at all, so stepping back off a link lands on a
// bare url — and that url opened fresh is the stock board. Read as "no board
// here, leave the panel alone", one address meant two boards.
test('a bare url is the stock board, not nothing to do', () => {
  render(<Bar />)
  act(() => engine.patch({ dlyFb: 1.4, filtRes: 1.2, bodyX: 0.7 }))

  arrive('')
  expect(engine.controls.get().dlyFb).toBe(DEFAULT_CONTROLS.dlyFb)
  expect(engine.controls.get().filtRes).toBe(DEFAULT_CONTROLS.filtRes)
  // Your finger is the exception: the link never carried it either way.
  expect(engine.controls.get().bodyX).toBe(0.7)
})

test('the last turn before the tab goes is in the url it leaves', () => {
  render(<Bar />)
  act(() => engine.set('dlyFb', 1.3))
  const leaving = boardUrl(engine.controls.get())
  expect(window.location.href).not.toBe(leaving)
  fireEvent(window, new Event('pagehide'))
  expect(window.location.href).toBe(leaving)
})

test('the last turn is in the url once the tab goes to the background', () => {
  render(<Bar />)
  act(() => engine.set('dlyFb', 1.1))
  const leaving = boardUrl(engine.controls.get())
  expect(window.location.href).not.toBe(leaving)
  const hidden = vi
    .spyOn(document, 'visibilityState', 'get')
    .mockReturnValue('hidden')
  fireEvent(document, new Event('visibilitychange'))
  hidden.mockRestore()
  expect(window.location.href).toBe(leaving)
})

test('the board the arc travels to rides in the link, and leaves with it', () => {
  render(<Bar />)
  act(() => {
    engine.set('dlyFb', 1.1)
    farBoard.set({ ...DEFAULT_CONTROLS, combFb: 0.8 })
  })
  fireEvent(window, new Event('pagehide'))
  const { hash } = window.location
  expect(hash).toContain('far=')

  arrive('')
  expect(farBoard.get()).toBeNull()
  arrive(hash)
  expect(farBoard.get()?.combFb).toBe(0.8)
  expect(engine.controls.get().dlyFb).toBe(1.1)
  arrive('#set=combFb:0.9')
  expect(farBoard.get()).toBeNull()
})

test('a saved board with no end of its own keeps the one in hand', () => {
  const far = { ...DEFAULT_CONTROLS, combFb: 0.8 }
  expect(carryFar('p=abc&v=3', null)).toBe('p=abc&v=3')
  expect(carryFar('p=abc&far=xyz', far)).toBe('p=abc&far=xyz')
  const kept = farFromHash(carryFar('p=abc&v=3', far), DEFAULT_CONTROLS)
  expect(kept?.combFb).toBe(0.8)
})

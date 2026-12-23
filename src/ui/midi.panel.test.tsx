// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, test, vi } from 'vitest'

import { sliderFor } from './controls/index.ts'
import { midi } from './midi.ts'
import { MidiButton, MidiMenuItem, MidiSheet } from './MidiPanel.tsx'
import { fromPos } from './slider-scale.ts'
import { ControlSlider } from './Slider.tsx'
import './testDom.ts'

// The wire lives behind a button in the nameplate row, and its setup takes the
// board's place while it is open. What that has to get right is the half it leaves outside:
// a bound knob goes inert when the board moves out from under it, and the panel
// saying nothing about that is a board whose knobs have quietly stopped working.

const tab = () => screen.getByRole('button', { name: /^midi/ })
const view = () => screen.queryByRole('region', { name: 'midi' })

function Panel() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <MidiButton open={open} onToggle={() => setOpen(o => !o)} />
      {open && <MidiSheet onClose={() => setOpen(false)} />}
    </>
  )
}

afterEach(() => {
  midi.status.set('idle')
  midi.bindings.set({})
  midi.pickups.set({})
})

test('a second connect while the browser is asking asks nothing more', () => {
  const requestMIDIAccess = vi.fn(() => new Promise<MIDIAccess>(() => {}))
  vi.stubGlobal('navigator', { requestMIDIAccess })
  try {
    midi.enable()
    midi.enable()
    expect(requestMIDIAccess).toHaveBeenCalledTimes(1)
    expect(midi.status.get()).toBe('requesting')
  } finally {
    vi.unstubAllGlobals()
  }
})

test('the wire costs the panel nothing until it is asked for', () => {
  render(<Panel />)
  expect(view()).toBeNull()
  fireEvent.click(tab())
  expect(screen.getByRole('region', { name: 'midi' })).toBeTruthy()
})

// The view stands where the board's own ⚟ are, so it has to bind a control
// without them.
test('the view puts any control on a knob from its own picker', async () => {
  midi.status.set('ready')
  render(<Panel />)
  fireEvent.click(tab())
  await act(() => import('./MidiWired.tsx'))
  const send = sliderFor('dlySend')
  fireEvent.change(
    await screen.findByRole('combobox', { name: 'control to put on a knob' }),
    { target: { value: send.key } },
  )
  fireEvent.click(screen.getByRole('button', { name: /^bind .* to a knob$/ }))
  expect(midi.armed.get()).toBe(send.key)
  act(() => midi.arm(null))
})

test('escape and the close button both shut it', () => {
  render(<Panel />)
  fireEvent.click(tab())
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(view()).toBeNull()

  fireEvent.click(tab())
  fireEvent.click(screen.getByRole('button', { name: 'close' }))
  expect(view()).toBeNull()
})

test('escape with a knob waiting on the wire lets go of it and leaves the view up', async () => {
  midi.status.set('ready')
  render(<Panel />)
  fireEvent.click(tab())
  await act(() => import('./MidiWired.tsx'))
  act(() => midi.arm('combMix'))
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(midi.armed.get()).toBeNull()
  expect(view()).not.toBeNull()
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(view()).toBeNull()
})

test('escape with a slider armed before the view opened lets go of the slider and leaves the view', async () => {
  midi.status.set('ready')
  render(
    <>
      <ControlSlider def={sliderFor('dlyMix')} />
      <Panel />
    </>,
  )
  act(() => midi.arm('dlyMix'))
  fireEvent.click(tab())
  await act(() => import('./MidiWired.tsx'))
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(midi.armed.get()).toBeNull()
  expect(view()).not.toBeNull()
})

test('escape lets go of a waiting knob on a later open too', async () => {
  midi.status.set('ready')
  render(<Panel />)
  fireEvent.click(tab())
  await act(() => import('./MidiWired.tsx'))
  fireEvent.keyDown(window, { key: 'Escape' })
  fireEvent.click(tab())
  for (const wait of [
    () => midi.arm('combMix'),
    () => midi.armThrow('crush'),
    () => midi.learnSequence(),
    () => midi.learnSplit(true),
  ]) {
    act(() => wait())
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(midi.waiting()).toBe(false)
    expect(view()).not.toBeNull()
  }
})

test('moving the effect value while the pad is armed arms the new value', async () => {
  midi.status.set('ready')
  render(<Panel />)
  fireEvent.click(tab())
  await act(() => import('./MidiWired.tsx'))
  const send = sliderFor('dlySend')
  fireEvent.change(
    await screen.findByRole('combobox', { name: 'control for the effect pad' }),
    { target: { value: send.key } },
  )
  const range = screen.getByRole('slider', {
    name: 'value while the pad is down',
  })
  fireEvent.change(range, { target: { value: '1' } })
  fireEvent.click(
    screen.getByRole('button', { name: `bind ${send.label} to a pad` }),
  )
  fireEvent.change(range, { target: { value: '0.25' } })
  expect(midi.armedEffect.get()).toEqual({
    control: send.key,
    value: fromPos(send, 0.25),
  })
  act(() => midi.armEffect(null))
})

// The one thing that must survive being folded away. A stranded knob is one the
// board has moved out from under — it does nothing until you sweep it back
// through its value — and the count is the only thing on screen that says so.
test('the button carries only what has gone inert', () => {
  const { rerender } = render(<Panel />)
  expect(tab().textContent).toBe('midi')

  midi.status.set('ready')
  midi.bindings.set({ combMix: { controller: 1, channel: 0 } })
  rerender(<Panel />)
  expect(tab().textContent).toBe('midi')

  midi.pickups.set({ combMix: 0.5 })
  rerender(<Panel />)
  expect(tab().textContent).toContain('1 waiting')
})

test('a browser with no web midi says so rather than offering the wire', () => {
  midi.status.set('unsupported')
  render(<Panel />)
  expect(tab().textContent).toContain('n/a')
  fireEvent.click(tab())
  expect(screen.getByRole('region', { name: 'midi' }).textContent).toMatch(
    /no Web MIDI/,
  )
})

// The menu's way in stands for the button a touch screen leaves out, which is
// only left out while the wire is off.
test('the menu offers the wire only while it is off and could be on', () => {
  const { rerender } = render(
    <MidiMenuItem className="item" onPick={() => {}} />,
  )
  expect(screen.getByRole('menuitem', { name: 'midi' })).toBeTruthy()

  midi.status.set('ready')
  rerender(<MidiMenuItem className="item" onPick={() => {}} />)
  expect(screen.queryByRole('menuitem')).toBeNull()

  midi.status.set('unsupported')
  rerender(<MidiMenuItem className="item" onPick={() => {}} />)
  expect(screen.queryByRole('menuitem')).toBeNull()
})

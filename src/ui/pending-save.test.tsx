// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

import { DEFAULT_CONTROLS } from '../controls.ts'
import { engine } from '../engine/engine.ts'
import { App } from './App.tsx'
import { boardHash } from './share.ts'
import './testDom.ts'

import type { SavedVoice } from './voiceModel.ts'

// The save somebody presses before they have an account. It is held, the app
// asks why-an-account, and the sign-in that answers writes the board that was
// on screen when the key went down — rather than making them find the save
// button a second time.
//
// The whole cloud is a stand-in here: what is under test is the handover
// between a press and a sign-in, and Firestore has nothing to say about it.

const cloud = vi.hoisted(() => {
  const user = { uid: 'u1', name: 'Tester', photo: null }
  const state = {
    user,
    signedIn: false,
    voices: [] as SavedVoice[],
    writes: [] as SavedVoice[][],
    listener: null as ((u: typeof user | null) => void) | null,
  }
  return state
})

vi.mock('./cloud.ts', () => ({
  wasSignedIn: () => false,
  warmSignIn: () => {},
  // Firebase's own subscription fires immediately with whoever is restored, so
  // this one does too — which is what makes the order of the popup and the
  // subscription beside the point.
  watchAuth: (onUser: (u: unknown) => void) => {
    cloud.listener = onUser
    onUser(cloud.signedIn ? cloud.user : null)
    return Promise.resolve(() => {
      cloud.listener = null
    })
  },
  // The popup resolves before the panel has subscribed, which is the order a
  // browser's first sign-in actually takes: the subscription goes on when the
  // press flips the hook into wanting one.
  signIn: () => {
    cloud.signedIn = true
    cloud.listener?.(cloud.user)
    return Promise.resolve(cloud.user)
  },
  signOut: () => Promise.resolve(),
  fetchHome: () => Promise.resolve({ voices: cloud.voices, recent: [] }),
  fetchPrefs: () => Promise.resolve(undefined),
  putPrefs: () => Promise.resolve(),
  editVoices: async (
    _uid: string,
    edit: (voices: SavedVoice[]) => SavedVoice[],
  ) => {
    await Promise.resolve()
    const next = edit([...cloud.voices])
    cloud.voices = next
    cloud.writes.push([...next])
    return next
  },
  putSession: () => Promise.resolve([]),
}))

beforeEach(() => {
  cloud.signedIn = false
  cloud.voices = []
  cloud.writes = []
  cloud.listener = null
})

const press = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole('button', { name }))
const menuRow = (name: string | RegExp) =>
  screen.getByRole('menuitem', { name })

const save = () => {
  press('board')
  press('save')
}
const signIn = () => press('sign in')
/** The row the app menu carries once somebody is signed in. */
const signedIn = async () => {
  press('menu')
  await waitFor(() => {
    expect(menuRow('sign out')).toBeTruthy()
  })
  press('menu')
}

/** The name the dialog says the waiting save will land under. */
const pendingName = () =>
  screen.getByRole('dialog', { name: 'why sign in' }).querySelector('b')
    ?.textContent ?? ''

test('a save pressed signed out lands on the sign-in that answers it', async () => {
  render(<App />)
  // A board worth keeping: the stock one spells out as the empty hash, which
  // would let a save that wrote nothing at all pass this.
  act(() => {
    engine.writeBoard({ ...DEFAULT_CONTROLS, chipStarve: 0.8 })
  })
  const board = boardHash('', engine.controls.get())
  expect(board).not.toBe('')

  save()
  const name = pendingName()
  expect(name).not.toBe('')

  fireEvent.click(screen.getByRole('button', { name: 'sign in with Google' }))

  await waitFor(() => {
    expect(cloud.writes.length).toBe(1)
  })
  const saved = cloud.writes[0]!
  expect(saved.map(v => v.name)).toEqual([name])
  // The board as it stood when the key went down, spelled the way a link
  // spells it.
  expect(saved[0]!.query).toBe(board)
  // And the question is gone, because it has been answered.
  expect(screen.queryByRole('dialog', { name: 'why sign in' })).toBe(null)
})

test('the held save never overwrites a voice the account already had', async () => {
  render(<App />)
  save()
  const name = pendingName()
  // The name was worked out against an empty list, because signed out there is
  // no list. The account turns out to have that name already.
  cloud.voices = [{ name, query: 'chipStarve=1' }]

  fireEvent.click(screen.getByRole('button', { name: 'sign in with Google' }))

  await waitFor(() => {
    expect(cloud.writes.length).toBe(1)
  })
  const saved = cloud.writes[0]!
  expect(saved.map(v => v.name)).toEqual([name, `${name} 2`])
  expect(saved[0]!.query).toBe('chipStarve=1')
})

test('a save keeps a voice another machine saved after this tab loaded', async () => {
  render(<App />)
  signIn()
  await signedIn()
  // This tab fetched an empty list. Another machine saves a voice after that.
  cloud.voices = [{ name: 'from the phone', query: 'chipStarve=1' }]

  act(() => {
    engine.writeBoard({ ...DEFAULT_CONTROLS, chipStarve: 0.8 })
  })
  fireEvent.keyDown(window, { key: 's', ctrlKey: true })

  await waitFor(() => {
    expect(cloud.writes.length).toBe(1)
  })
  expect(cloud.writes[0]!.map(v => v.name)[0]).toBe('from the phone')
  expect(cloud.writes[0]!.length).toBe(2)
})

test('closing the card drops the held save', async () => {
  render(<App />)
  act(() => {
    engine.writeBoard({ ...DEFAULT_CONTROLS, chipStarve: 0.8 })
  })
  save()
  expect(pendingName()).not.toBe('')
  fireEvent.click(screen.getByRole('button', { name: 'close' }))

  signIn()
  await signedIn()
  await new Promise(r => setTimeout(r, 20))
  expect(cloud.writes).toEqual([])
})

// A sign-in with no save behind it used to hand back an open library with a
// name box in it, which read as a prompt to save.
test('a sign-in nobody was mid-save for writes nothing, and opens nothing', async () => {
  render(<App />)
  signIn()

  await signedIn()
  expect(cloud.writes).toEqual([])
  expect(screen.queryByRole('group', { name: 'saved voices' })).toBe(null)
  expect(screen.queryByLabelText('name for this voice')).toBe(null)
})

test('sign out lives in the app menu, not among the saved voices', async () => {
  render(<App />)
  signIn()
  await signedIn()

  press('board')
  press(/^saved voices/)
  expect(screen.queryByRole('menuitem', { name: 'sign out' })).toBe(null)

  press('menu')
  expect(menuRow('sign out')).toBeTruthy()
})

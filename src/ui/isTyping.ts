// Where a keypress belongs to the control rather than to the board. A range
// input keeps focus after a drag ends, so it must not count as typing or a
// slider would swallow every shortcut key until focus moves elsewhere.
const TYPING = new Set(['INPUT', 'TEXTAREA', 'SELECT'])

export function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target instanceof HTMLInputElement && target.type === 'range')
    return false
  return TYPING.has(target.tagName)
}

const PRESSABLE = 'button, summary, [role=button], [role=menuitem]'

// The button a pointer last pressed, until Tab moves the focus. `:focus-visible`
// cannot tell: the browser turns the ring on at the next key, Space included.
let pointed: Element | null = null
if (typeof document !== 'undefined') {
  document.addEventListener(
    'pointerdown',
    e => {
      pointed = e.target instanceof Element ? e.target.closest(PRESSABLE) : null
    },
    true,
  )
  document.addEventListener(
    'keydown',
    e => {
      if (e.key === 'Tab') pointed = null
    },
    true,
  )
  // A button clicks as Space comes up, whatever took the press.
  document.addEventListener(
    'keyup',
    e => {
      if (e.key === ' ' && pointed !== null && e.target === pointed)
        e.preventDefault()
    },
    true,
  )
}

/** Whether Space presses a control the keyboard focused. A pointer press also
    focuses a button, and leaves Space to the run line. */
export const pressesSpace = (target: EventTarget | null) =>
  target instanceof Element &&
  target !== pointed &&
  target.matches(PRESSABLE) &&
  target.matches(':focus-visible')

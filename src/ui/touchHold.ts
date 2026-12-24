import { useRef, type PointerEvent } from 'react'

// A finger landing on a slider may be starting to scroll the page. The browser
// moves the thumb under it at once and only then decides, so a touch writes
// nothing until it slides along the track or lifts off without scrolling.
const ALONG = 6

export function useTouchHold(write: (value: number) => void) {
  const touch = useRef<{ x: number; value: number | null } | null>(null)

  const settle = () => {
    const held = touch.current
    touch.current = null
    if (held && held.value !== null) write(held.value)
  }

  return {
    down: (e: PointerEvent) => {
      touch.current =
        e.pointerType === 'touch' ? { x: e.clientX, value: null } : null
    },
    move: (e: PointerEvent) => {
      const held = touch.current
      if (held && Math.abs(e.clientX - held.x) > ALONG) settle()
    },
    up: settle,
    /** The browser took the touch to scroll. */
    cancel: () => {
      touch.current = null
    },
    change: (value: number) => {
      if (touch.current) touch.current.value = value
      else write(value)
    },
  }
}

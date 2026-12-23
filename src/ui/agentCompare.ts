// What differs between two bender.listen readings, as short lines.

export interface Reading {
  peak: string
  reboots: number
  sources: string[]
  sourcePeaks: Record<string, string>
  bands: Record<string, Record<string, number>>
  drumHits: string[]
  effects: Record<string, string>
  rail: number
  arc: number
}

const STEP_DB = 3
const MAX_LINES = 14

const db = (text: string | undefined) => {
  const n = Number.parseFloat(text ?? '')
  return Number.isFinite(n) ? n : undefined
}

const signed = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(0)} dB`

function sets(label: string, was: readonly string[], now: readonly string[]) {
  const gained = now.filter(x => !was.includes(x))
  const lost = was.filter(x => !now.includes(x))
  return [
    ...(gained.length > 0 ? [`${label} started: ${gained.join(', ')}`] : []),
    ...(lost.length > 0 ? [`${label} stopped: ${lost.join(', ')}`] : []),
  ]
}

function level(name: string, was?: string, now?: string) {
  const [a, b] = [db(was), db(now)]
  return a !== undefined && b !== undefined && Math.abs(b - a) >= STEP_DB
    ? [`${name} ${signed(b - a)} (${now})`]
    : []
}

export function compareReadings(was: Reading, now: Reading) {
  const bands = now.sources.flatMap(source => {
    const before = was.bands[source] ?? {}
    const after = now.bands[source] ?? {}
    const moved = Object.entries(after).flatMap(([band, v]) => {
      const d = v - (before[band] ?? v)
      return Math.abs(d) >= STEP_DB ? [`${band} ${signed(d)}`] : []
    })
    return moved.length > 0 ? [`${source} bands: ${moved.join(', ')}`] : []
  })
  const lines = [
    ...level('peak', was.peak, now.peak),
    ...((was.peak === 'silent') !== (now.peak === 'silent')
      ? [`peak ${was.peak} to ${now.peak}`]
      : []),
    ...sets('sources', was.sources, now.sources),
    ...sets('drum hits', was.drumHits, now.drumHits),
    ...sets('effects', Object.keys(was.effects), Object.keys(now.effects)),
    ...now.sources.flatMap(s =>
      level(s, was.sourcePeaks[s], now.sourcePeaks[s]),
    ),
    ...Object.keys(now.effects).flatMap(e =>
      level(e, was.effects[e], now.effects[e]),
    ),
    ...bands,
    ...(now.reboots > 0 ? [`reboots: ${now.reboots}`] : []),
    ...(Math.abs(now.rail - was.rail) >= 0.05
      ? [`rail ${was.rail} to ${now.rail}`]
      : []),
    ...(Math.abs(now.arc - was.arc) >= 0.05
      ? [`arc ${was.arc} to ${now.arc}`]
      : []),
  ]
  return lines.length > 0
    ? lines.slice(0, MAX_LINES)
    : [`nothing moved by ${STEP_DB} dB or more`]
}

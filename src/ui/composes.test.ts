// @vitest-environment node

import { expect, test } from 'vitest'

import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

// A class composed from a kind that has gone drops out of the build without a
// word, and the button it dressed falls back to the browser's own.

const read = (path: string) =>
  readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

const names = (path: string) =>
  new Set([...read(path).matchAll(/\.([A-Za-z_][\w-]*)/g)].map(m => m[1]!))

const modules = readdirSync('src', { recursive: true, encoding: 'utf8' })
  .filter(f => f.endsWith('.module.css'))
  .map(f => join('src', f))

test('every class a module composes exists', () => {
  const missing = modules.flatMap(path =>
    [
      ...read(path).matchAll(/composes:\s*([^;]+?)(?:\s+from\s+'([^']+)')?;/g),
    ].flatMap(([, list, from]) => {
      const source = from === undefined ? path : join(dirname(path), from)
      const have = names(source)
      return list!
        .split(/\s+/)
        .filter(name => !have.has(name))
        .map(name => `${path}: ${name} from ${source}`)
    }),
  )
  expect(missing).toEqual([])
})

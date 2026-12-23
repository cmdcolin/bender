import { useState } from 'react'
import { sinceWords } from 'skillet-shared/relative-time'

import styles from './SavedVoices.module.css'
import { useFlash } from './useFlash.ts'
import { libraryErrorText } from './useSavedVoices.ts'
import { cleanVoiceName, RECENT_SHOWN, VOICE_NAME_MAX } from './voiceModel.ts'

import type { LibraryError } from './useSavedVoices.ts'
import type { RecentSession, SavedVoice } from './voiceModel.ts'

// The voice library, a page of the board menu: a synth's save and recall. The
// presets row is the app's own catalog, browsed by eye. This list is yours and
// starts empty. It is offered only while signed in.
export function SavedVoices(props: {
  voices: readonly SavedVoice[]
  /** The autosaved visits before this one, newest first. Recalling one morphs
      to its board and opening one lands it whole, as for a voice, but neither
      makes it the voice you are in. */
  recent: readonly RecentSession[]
  onRecallSession: (session: RecentSession) => void
  onOpenSession: (session: RecentSession) => void
  /** What the name box offers when you type nothing. A function rather than a
      value: working out which preset the board matches costs a pass over the
      catalog, and nothing wants that on every frame of a morph. Read when the
      menu opens, and by ctrl+S — which saves with the menu shut — so both
      offer the same name. */
  suggestName: () => string
  onSave: (name: string) => void
  onRecall: (voice: SavedVoice) => void
  /** The other half of recall: put the board on the address bar, which is what
      a link does, so the whole board arrives rather than being morphed into. */
  onOpen: (voice: SavedVoice) => void
  onDelete: (name: string) => void
  /** Resolves false when the clipboard refused, so the ✓ stands for something
      that happened rather than for something that was attempted. */
  onCopyLink: (voice: SavedVoice) => Promise<boolean>
  error: LibraryError | null
}) {
  const [name, setName] = useState('')
  // Read when the list opens, so the words stay still while it is up.
  const [suggested] = useState(props.suggestName)
  const [now] = useState(Date.now)
  // Which row's link just went to the clipboard. A copy is otherwise silent.
  const { shown: copied, flash: flashCopied } = useFlash<string>(1200)

  // Typing nothing saves under the suggestion the placeholder is already
  // showing. That is the whole ease of it: open, press save, done.
  const save = (given?: string) => {
    props.onSave(given ?? (cleanVoiceName(name) === '' ? suggested : name))
    setName('')
  }
  const copy = (voice: SavedVoice) => {
    void props.onCopyLink(voice).then(ok => {
      if (!ok) return
      flashCopied(voice.name)
    })
  }

  return (
    <div className={styles.body}>
      {/* Deliberately not a <form>: a form in a popover submits, and
              in every engine that means a navigation unless it is
              cancelled — one keystroke from throwing the board away.
              Enter is wired straight to the same call. */}
      <div className={styles.saveRow}>
        <input
          className={styles.nameInput}
          type="text"
          value={name}
          maxLength={VOICE_NAME_MAX}
          placeholder={suggested}
          aria-label="name for this voice"
          onChange={e => setName(e.target.value)}
          onKeyDown={e => {
            const ctrlS =
              e.key.toLowerCase() === 's' && (e.ctrlKey || e.metaKey)
            if (ctrlS) e.preventDefault()
            if (e.key === 'Enter' || ctrlS) save()
          }}
        />
        <button className={styles.save} onClick={() => save()}>
          save
        </button>
      </div>
      {props.voices.length === 0 ? (
        <p className={styles.hint}>
          Nothing saved yet — press save to keep this board under the name in
          the box. It is stored on your account, so it is there on your next
          machine as well as your next session.
        </p>
      ) : (
        <>
          <div className={styles.list}>
            {props.voices.map(voice => (
              <div className={styles.row} key={voice.name}>
                <button
                  className={styles.recall}
                  title={`recall “${voice.name}” — shift+click overwrites it with the board on screen`}
                  onClick={e => {
                    if (e.shiftKey) save(voice.name)
                    else props.onRecall(voice)
                  }}
                >
                  {voice.name}
                </button>
                <button
                  className={styles.rowBtn}
                  aria-label={`open ${voice.name}`}
                  title={`open “${voice.name}” — the whole board at once, as a link would`}
                  onClick={() => props.onOpen(voice)}
                >
                  ↗
                </button>
                <button
                  className={styles.rowBtn}
                  aria-label={`copy a link to ${voice.name}`}
                  title={`copy a link to “${voice.name}”`}
                  onClick={() => copy(voice)}
                >
                  {copied === voice.name ? '✓' : '⧉'}
                </button>
                <button
                  className={styles.rowDel}
                  aria-label={`delete ${voice.name}`}
                  title={`delete “${voice.name}”`}
                  onClick={() => props.onDelete(voice.name)}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <p className={styles.hint}>
            A recall morphs the board across on the panel's own duration, ↗
            lands it whole the way a link does, and ⧉ copies a link that does
            what ↗ does.
          </p>
        </>
      )}
      {props.recent.length > 0 && (
        <>
          <p className={styles.subhead}>earlier sessions</p>
          <div className={styles.list}>
            {props.recent.slice(0, RECENT_SHOWN).map(session => {
              const kept = props.voices.find(v => v.query === session.query)
              return (
                <div className={styles.row} key={session.id}>
                  <button
                    className={styles.recall}
                    title={`bring back the board as it stood ${sinceWords(session.at, now)}`}
                    onClick={() => props.onRecallSession(session)}
                  >
                    {sinceWords(session.at, now)}
                    {kept && (
                      <span className={styles.savedAs}>
                        {' '}
                        saved as “{kept.name}”
                      </span>
                    )}
                  </button>
                  <button
                    className={styles.rowBtn}
                    aria-label={`open the session from ${sinceWords(session.at, now)}`}
                    title="open it whole, the way a link does"
                    onClick={() => props.onOpenSession(session)}
                  >
                    ↗
                  </button>
                </div>
              )
            })}
          </div>
        </>
      )}
      {props.error === null ? null : (
        <p className={styles.err}>{libraryErrorText(props.error)}</p>
      )}
    </div>
  )
}

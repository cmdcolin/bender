import { useState } from 'react'

import styles from './Account.module.css'
import { warmSignIn } from './cloud.ts'
import { menuItem } from './menuItems.ts'
import { Tip } from './Tip.tsx'

import type { CloudUser } from './cloud.ts'
import type { CloudStatus } from './useSavedVoices.ts'

// The way in, in the title row. It goes once somebody is signed in.
export function SignInButton(props: {
  user: CloudUser | null
  status: CloudStatus
  onSignIn: () => void
}) {
  if (props.user !== null) return null
  // `sign in` would flash false for as long as Firebase takes to confirm what
  // the last visit already recorded, so a session still being restored says `…`.
  const checking = props.status === 'loading'
  return (
    <Tip
      text={
        checking
          ? 'Checking your account…'
          : 'Sign in to keep boards under a name on your account. Everything else here works signed out.'
      }
    >
      <button
        className={styles.signIn}
        disabled={checking}
        // The popup has to open inside the browser's allowance for the click
        // that asked for it, and a first sign-in that spent it downloading the
        // SDK got the window blocked. Pointing at the button is reason enough
        // to fetch.
        onPointerEnter={() => warmSignIn()}
        onFocus={() => warmSignIn()}
        onClick={() => props.onSignIn()}
      >
        {checking ? '…' : 'sign in'}
      </button>
    </Tip>
  )
}

// Signing out, as a row of the app menu.
export function SignOutRow(props: { user: CloudUser; onSignOut: () => void }) {
  const [broken, setBroken] = useState(false)

  const name = props.user.name ?? props.user.uid.slice(0, 6)
  const photo = props.user.photo
  return (
    <button
      role="menuitem"
      className={`${menuItem(false)} ${styles.signOut}`}
      title={`signed in as ${name}`}
      onClick={() => props.onSignOut()}
    >
      {/* CROSS_REPO_SYNC(account-avatar) */}
      {photo === null || broken ? (
        <span className={styles.initial} aria-hidden>
          {(name.trim()[0] ?? '?').toUpperCase()}
        </span>
      ) : (
        <img
          className={styles.avatar}
          src={photo}
          alt=""
          // Google serves an avatar only to a request that names no
          // referrer.
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
        />
      )}
      {/* CROSS_REPO_SYNC_END(account-avatar) */}
      sign out
    </button>
  )
}

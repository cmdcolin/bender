import styles from './SpeakerMark.module.css'

export const SpeakerMark = ({ muted }: { muted: boolean }) => (
  <svg className={styles.speaker} viewBox="0 0 12 12" aria-hidden="true">
    <path d="M1 4h2.5L7 1v10L3.5 8H1Z" />
    {muted ? (
      <path d="M8.5 4.2 9.2 3.5 10.5 4.8 11.8 3.5 12.5 4.2 11.2 5.5 12.5 6.8 11.8 7.5 10.5 6.2 9.2 7.5 8.5 6.8 9.8 5.5Z" />
    ) : (
      <path
        d="M8.5 4a2.5 2.5 0 0 1 0 4M9.5 2.5a4.5 4.5 0 0 1 0 7"
        fill="none"
        stroke="currentColor"
      />
    )}
  </svg>
)

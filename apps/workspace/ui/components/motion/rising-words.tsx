import { Fragment, type CSSProperties, type JSX } from 'react'

/** A headline whose words rise out of their line once, as on the website: for the few sentences a first visit is remembered by. */
export function RisingWords({ text }: { text: string }): JSX.Element {
  return (
    <>
      {text.split(/\s+/).filter(Boolean).map((word, i) => (
        <Fragment key={i}>
          {i > 0 && ' '}
          <span className="rising-word">
            <span style={{ '--word': i } as CSSProperties}>{word}</span>
          </span>
        </Fragment>
      ))}
    </>
  )
}

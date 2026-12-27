import type { JSX, ReactNode } from 'react'

export function HelpSection({ heading, children }: { heading: string; children: ReactNode }): JSX.Element {
  return (
    <section className="mt-9">
      <h2 className="text-section mb-3 font-medium">{heading}</h2>
      {children}
    </section>
  )
}

export function Moments({ when }: { when: readonly string[] }): JSX.Element {
  return (
    <ul className="marker:text-subtle list-disc space-y-1.5 pl-5 leading-7">
      {when.map((moment) => (
        <li key={moment}>{moment}</li>
      ))}
    </ul>
  )
}

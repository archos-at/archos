import type { JSX, ReactNode } from 'react'

/** One answer of a `dl`, found by the word in front of it. */
export const Fact = ({ label, children }: { label: string; children: ReactNode }): JSX.Element => (
  <div className="flex flex-col gap-x-4 sm:flex-row">
    <dt className="text-muted-foreground w-36 shrink-0">{label}</dt>
    <dd className="min-w-0 max-w-prose text-pretty">{children}</dd>
  </div>
)

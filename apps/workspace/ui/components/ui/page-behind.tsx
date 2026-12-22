import type { JSX, ReactNode } from 'react'

export function PageBehind({ children }: { children: ReactNode }): JSX.Element {
  return <div data-page-behind>{children}</div>
}

'use client'

import { Component, createContext, useContext, type JSX, type ReactNode } from 'react'

const WindowOpen = createContext(true)

export const useWindowOpen = (): boolean => useContext(WindowOpen)

/** Tells the panel of a window whether its owner still wants it open; a window that keeps its own state counts as open. */
export const WindowOpenProvider = ({ open = true, children }: { open?: boolean; children: ReactNode }): JSX.Element => (
  <WindowOpen.Provider value={open}>{children}</WindowOpen.Provider>
)

/** What a window shows stays as it was while the window closes: the value it was opened for is often gone by then. */
export class ClosingContent extends Component<{ open: boolean; children: ReactNode }> {
  override shouldComponentUpdate(next: { open: boolean }): boolean {
    return next.open
  }

  override render(): ReactNode {
    return this.props.children
  }
}

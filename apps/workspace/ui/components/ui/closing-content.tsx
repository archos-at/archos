'use client'

import { Component, createContext, useContext, type JSX, type ReactNode } from 'react'

const WindowOpen = createContext(true)
const PanelAround = createContext(true)

export const useWindowOpen = (): boolean => useContext(WindowOpen)

/** Tells the panel of a window whether its owner still wants it open; a window that keeps its own state counts as open. */
export const WindowOpenProvider = ({ open = true, children }: { open?: boolean; children: ReactNode }): JSX.Element => (
  <WindowOpen.Provider value={open}>{children}</WindowOpen.Provider>
)

/** A window asked for from inside another one closes with it, although its owner in there no longer hears a word. */
export const useOpenWithin = (open: boolean | undefined): boolean | undefined => {
  const around = useContext(PanelAround)
  return open === undefined ? undefined : open && around
}

class AsItStood extends Component<{ open: boolean; children: ReactNode }> {
  override shouldComponentUpdate(next: { open: boolean }): boolean {
    return next.open
  }

  override render(): ReactNode {
    return this.props.children
  }
}

/** What a window shows stays as it was while the window closes: the value it was opened for is often gone by then. */
export const ClosingContent = ({ open, children }: { open: boolean; children: ReactNode }): JSX.Element => (
  <PanelAround.Provider value={open}>
    <AsItStood open={open}>{children}</AsItStood>
  </PanelAround.Provider>
)

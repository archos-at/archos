'use client'

import { createContext, useContext } from 'react'

export type HtmlViewAsk = (text: string) => boolean

const HtmlViewAskContext = createContext<HtmlViewAsk | null>(null)

export const HtmlViewAskProvider = HtmlViewAskContext.Provider

export function useHtmlViewAsk(): HtmlViewAsk | null {
  return useContext(HtmlViewAskContext)
}

let fullscreenHolder: object | null = null

export function claimViewFullscreen(owner: object): boolean {
  if (fullscreenHolder !== null && fullscreenHolder !== owner) return false
  fullscreenHolder = owner
  return true
}

export function releaseViewFullscreen(owner: object): void {
  if (fullscreenHolder === owner) fullscreenHolder = null
}

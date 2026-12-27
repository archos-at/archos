import { create } from 'zustand'

/** What the open pages are called right now, letter by letter, for whatever shows their name beside them. */
const useShownTitles = create<{ readonly titles: Readonly<Record<string, string>> }>(() => ({ titles: {} }))

export const titleShown = (documentId: string, title: string): void => useShownTitles.setState(({ titles }) => ({ titles: { ...titles, [documentId]: title } }))

export const titleNoLongerShown = (documentId: string): void =>
  useShownTitles.setState(({ titles }) => ({ titles: Object.fromEntries(Object.entries(titles).filter(([id]) => id !== documentId)) }))

export const useShownTitle = (documentId: string | null): string | null => useShownTitles(({ titles }) => (documentId === null ? null : (titles[documentId] ?? null)))

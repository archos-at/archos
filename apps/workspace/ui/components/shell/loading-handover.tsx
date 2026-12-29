'use client'

import { useEffect } from 'react'
import { asWebAnimation, motionQuick, prefersReducedMotion } from '@/components/motion'

const LOADING = '[aria-busy="true"], [data-slot="skeleton"], [data-slot="spinner"]'

const stoodForLoading = (node: Node): boolean =>
  node instanceof Element && (node.matches(LOADING) || node.querySelector(LOADING) !== null)

const fades = (node: Node): node is HTMLElement =>
  node instanceof HTMLElement && !stoodForLoading(node) && node.closest('button') === null && node.getAnimations().length === 0

const TITLE = '[data-slot="page-header"]'

const titled = (node: Node): boolean =>
  node instanceof Element && (node.matches(TITLE) || node.querySelector(`:scope > ${TITLE}`) !== null)

/** A title the placeholder already showed stays where it is; what arrives beside it is what fades. */
function newBesideTheTitle(node: Node, titleStood: boolean): Node[] {
  if (!titleStood || !titled(node)) return [node]
  const element = node as Element
  return element.matches(TITLE) ? [] : [...element.children].filter((child) => !child.matches(TITLE))
}

export function fadeInWhatWasLoading(records: readonly MutationRecord[]): void {
  const places = new Set<Node>()
  const titledPlaces = new Set<Node>()
  const moved = new Set<Node>()
  for (const { target, removedNodes } of records) {
    const removed = [...removedNodes]
    for (const node of removed) if (node.isConnected) moved.add(node)
    if (removed.some((node) => !node.isConnected && stoodForLoading(node))) places.add(target)
    if (removed.some(titled)) titledPlaces.add(target)
  }
  if (places.size === 0 || prefersReducedMotion()) return
  for (const { target, addedNodes } of records) {
    if (!places.has(target)) continue
    for (const added of addedNodes) {
      if (!added.isConnected || moved.has(added)) continue
      for (const node of newBesideTheTitle(added, titledPlaces.has(target))) {
        if (fades(node)) node.animate([{ opacity: 0 }, {}], asWebAnimation(motionQuick))
      }
    }
  }
}

const images = (nodes: Iterable<Node>): HTMLImageElement[] =>
  [...nodes].flatMap((node) =>
    node instanceof HTMLImageElement ? [node] : node instanceof Element ? [...node.querySelectorAll('img')] : []
  )

export function fadeInImage(image: HTMLImageElement): void {
  if (prefersReducedMotion() || image.getAnimations().length > 0 || getComputedStyle(image).opacity === '0') return
  image.animate([{ opacity: 0 }, {}], asWebAnimation(motionQuick))
}

/** Fades in, wherever in the app that happens, what takes the place of a skeleton or a spinner, and a picture that had to be fetched. */
export function LoadingHandover(): null {
  useEffect(() => {
    const awaited = new WeakSet<EventTarget>()
    const expect = (nodes: Iterable<Node>): void => {
      for (const image of images(nodes)) if (!image.complete) awaited.add(image)
    }
    const loaded = ({ target }: Event): void => {
      if (target instanceof HTMLImageElement && awaited.delete(target)) fadeInImage(target)
    }
    const observer = new MutationObserver((records) => {
      fadeInWhatWasLoading(records)
      for (const { addedNodes } of records) expect(addedNodes)
    })
    expect([document.body])
    observer.observe(document.body, { childList: true, subtree: true })
    document.addEventListener('load', loaded, true)
    return () => {
      observer.disconnect()
      document.removeEventListener('load', loaded, true)
    }
  }, [])
  return null
}

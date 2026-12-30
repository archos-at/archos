'use client'

import { useEffect, useState, type ComponentType, type JSX } from 'react'

export interface OnDemand<Props extends object> {
  (props: Props): JSX.Element
  prefetch: () => Promise<void>
}

/** A component whose code loads when it is first shown, or earlier through `prefetch`. Once the code is there it renders at once, without a frame of `Waiting`. */
export function onDemand<Props extends object>(
  load: () => Promise<ComponentType<Props>>,
  Waiting: ComponentType<Props>
): OnDemand<Props> {
  let loaded: ComponentType<Props> | null = null
  let loading: Promise<void> | null = null

  const start = (): Promise<void> => {
    loading ??= load().then(
      (component) => {
        loaded = component
      },
      (error: unknown) => {
        loading = null
        throw error
      }
    )
    return loading
  }

  function Shown(props: Props): JSX.Element {
    const [, setArrived] = useState(loaded !== null)
    const [failure, setFailure] = useState<{ error: unknown } | null>(null)
    useEffect(() => {
      let live = true
      start().then(
        () => live && setArrived(true),
        (error: unknown) => live && setFailure({ error })
      )
      return () => {
        live = false
      }
    }, [])
    if (failure) throw failure.error
    const Loaded = loaded ?? Waiting
    return <Loaded {...props} />
  }

  return Object.assign(Shown, { prefetch: () => start().catch(() => undefined) })
}

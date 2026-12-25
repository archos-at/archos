'use client'

import { useState, type JSX } from 'react'
import type { BimViewerElement } from '../lib/model-index'
import { IfcModelViewer } from './ifc-model-viewer'

const NOTHING_READ: readonly BimViewerElement[] = []

/** The building of an earlier version, to look at from all sides; what was read about its elements belongs to the newest one. */
export function EarlierModel({ address, className }: { address: string; className?: string }): JSX.Element {
  const [attempt, setAttempt] = useState(0)
  return (
    <IfcModelViewer
      key={attempt}
      sourceUrl={address}
      elements={NOTHING_READ}
      compact={false}
      onRetry={() => setAttempt((before) => before + 1)}
      className={className}
    />
  )
}

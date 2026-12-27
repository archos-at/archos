'use client'

import { useCallback, useState, type JSX } from 'react'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { AGENT_KIND } from '@/lib/agent-kind'
import { PRODUCT_NAME } from '@/lib/brand'
import { PlanDrawingPicture } from '@/shared/components/PlanDrawing/plan-drawing'
import type { PlanDrawings } from './use-plan-drawings'
import { useVersionName } from './use-version-name'

/** The drawings on one page, as pictures under the marks: older ones faded, the one being drawn on left to its canvas. */
export function DrawingsLayer({ page, drawings }: { page: number; drawings: PlanDrawings }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const nameOf = useVersionName(drawings.documentId)
  const [aspect, setAspect] = useState<number | null>(null)
  const measure = useCallback((node: HTMLDivElement | null) => {
    if (!node) return
    const observer = new ResizeObserver(() => {
      if (node.clientWidth > 0) setAspect(Math.round((node.clientHeight / node.clientWidth) * 1000) / 1000)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  const isDrawing = drawings.page === page
  if (!drawings.shown && !isDrawing) return null
  const older = drawings.older.filter((drawing) => drawing.page === page)
  const current = drawings.current.filter((drawing) => drawing.page === page && !(isDrawing && drawing.mine))
  if (older.length + current.length === 0) return null
  const named = (author: string | null) => t('preview.drawings.by', { name: author ?? t('preview.drawings.somebody') })
  return (
    <div ref={measure} className="pointer-events-none absolute inset-0" data-testid="plan-drawings-layer">
      {aspect !== null && 
        older.map((drawing) => {
          const version = drawings.versions.find(({ versionId }) => versionId === drawing.versionId)
          return (
            <PlanDrawingPicture
              key={drawing.id}
              drawing={drawing}
              aspect={aspect}
              alt={named(drawing.authorName)}
              tag={version && nameOf(version)}
              isFaded
            />
          )
        })}
      {aspect !== null &&
        current.map((drawing) => (
          <PlanDrawingPicture
            key={drawing.id}
            drawing={drawing}
            aspect={aspect}
            alt={named(drawing.authorName)}
            tag={drawing.authorKind === AGENT_KIND ? PRODUCT_NAME : undefined}
            isFaded={false}
          />
        ))}
    </div>
  )
}

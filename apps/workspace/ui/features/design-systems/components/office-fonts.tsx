'use client'

import { useEffect, useState, type JSX } from 'react'
import {
  designSystemFileUrl,
  type DesignJson,
  type DesignSystemDetail,
  type FaceSlot,
} from '@/adapters/api/design-systems-client'
import { useLocale, useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { drawsFamily } from '../lib/look-drawing'

const FILE_KEY = /^(\d{3})(italic)?$/

const letterFaces = (design: DesignJson): FaceSlot[] => {
  const { heading, body } = design.type as Record<string, FaceSlot>
  return [heading, body]
}

/** The families of the look this browser has no letters for. */
export const familiesNotDrawn = (design: DesignJson, loaded: ReadonlySet<string> = new Set()): string[] => [
  ...new Set(
    letterFaces(design)
      .map(({ family }) => family)
      .filter((family) => !drawsFamily(family) && !loaded.has(family))
  ),
]

/** Loads the faces the office stored itself, so its samples are set in them, and names those it may not serve. */
export function useOfficeFonts(detail: DesignSystemDetail | null, design: DesignJson | null): string[] {
  const [loaded, setLoaded] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => {
    if (!detail || typeof FontFace === 'undefined') return
    let current = true
    const added: FontFace[] = []
    for (const face of letterFaces(detail.design).filter(({ family }) => !drawsFamily(family))) {
      for (const [key, path] of Object.entries(face.files)) {
        const [, weight, italic] = FILE_KEY.exec(key) ?? []
        if (!weight) continue
        const font = new FontFace(face.family, `url("${designSystemFileUrl(detail.id, path)}")`, {
          weight,
          style: italic ?? 'normal',
        })
        font
          .load()
          .then(() => {
            if (!current) return
            document.fonts.add(font)
            added.push(font)
            setLoaded((families) => new Set([...families, face.family]))
          })
          .catch(() => undefined)
      }
    }
    return () => {
      current = false
      for (const font of added) document.fonts.delete(font)
    }
  }, [detail])
  return design ? familiesNotDrawn(design, loaded) : []
}

export function FontsShownElsewhere({ families }: { families: readonly string[] }): JSX.Element | null {
  const t = useTranslations(designSystemsCopy)
  const { locale } = useLocale()
  if (families.length === 0) return null
  return (
    <p className="text-muted-foreground text-sm" data-testid="fonts-shown-elsewhere">
      {t('type.shownWhereInstalled', { family: new Intl.ListFormat(locale).format(families), count: families.length })}
    </p>
  )
}

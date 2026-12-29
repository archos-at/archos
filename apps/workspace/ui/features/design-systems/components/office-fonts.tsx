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
import type { Uploads } from '../lib/look-uploads'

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

interface Letters {
  readonly family: string
  readonly weight: string
  readonly style: string
  readonly path: string
}

const lettersOf = (design: DesignJson): Letters[] =>
  letterFaces(design)
    .filter(({ family }) => !drawsFamily(family))
    .flatMap(({ family, files }) =>
      Object.entries(files).flatMap(([key, path]) => {
        const [, weight, italic] = FILE_KEY.exec(key) ?? []
        return weight ? [{ family, weight, style: italic ?? 'normal', path }] : []
      })
    )

/** Loads the faces the office stored or just picked, so its samples are set in them, and names those it may not serve. */
export function useOfficeFonts(detail: DesignSystemDetail | null, design: DesignJson | null, uploads: Uploads): string[] {
  const [loaded, setLoaded] = useState<ReadonlySet<string>>(new Set())
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set())
  const id = detail?.id ?? null
  const wanted = design ? JSON.stringify(lettersOf(design)) : '[]'
  useEffect(() => {
    if (!id || typeof FontFace === 'undefined') return
    let current = true
    const added: FontFace[] = []
    for (const { family, weight, style, path } of JSON.parse(wanted) as Letters[]) {
      const picked = uploads.get(path)
      const source = picked ? new Response(picked).arrayBuffer() : Promise.resolve(`url("${designSystemFileUrl(id, path)}")`)
      source
        .then((from) => new FontFace(family, from, { weight, style }).load())
        .then((font) => {
          if (!current) return
          document.fonts.add(font)
          added.push(font)
          setLoaded((families) => new Set([...families, family]))
        })
        .catch(() => {
          if (current) setFailed((paths) => new Set([...paths, path]))
        })
    }
    return () => {
      current = false
      for (const font of added) document.fonts.delete(font)
    }
  }, [id, wanted, uploads])
  if (!design) return []
  const onTheWay = id && typeof FontFace !== 'undefined' ? lettersOf(design).filter(({ path }) => !failed.has(path)) : []
  return familiesNotDrawn(design, new Set([...loaded, ...onTheWay.map(({ family }) => family)]))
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

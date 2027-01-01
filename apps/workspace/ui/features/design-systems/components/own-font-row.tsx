'use client'

import { useId, useRef, type JSX } from 'react'
import type { FaceSlot } from '@/adapters/api/design-systems-client'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { allowEmbedding } from '../lib/look-uploads'
import { faceFamily } from '../lib/look-drawing'
import { RefusalNote, SETTING_ROW, type DesignProps } from './design-system-sections'

/** The font of the titles or of the text: its files say what it is called and how strong it is. */
export function OwnFontRow({ slot, busy, design, editable, refusals, onChange, onAdd }: DesignProps & {
  slot: string
  busy: boolean
  onAdd: (files: File[]) => void
}): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const face = (design.type as Record<string, FaceSlot>)[slot]
  const theirOwn = face.licence.text === null
  return (
    <li className={SETTING_ROW} data-testid={`design-system-face-${slot}`}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="min-w-0 flex-1 text-sm font-medium">{t(`type.slots.${slot}`)}</span>
        <span className="text-muted-foreground truncate text-sm" style={{ fontFamily: faceFamily(face.family) }}>
          {face.family}
        </span>
        {editable ? (
          <>
            <Button type="button" data-attr="appearance-font-file-add" size="sm" variant="secondary" disabled={busy} onClick={() => input.current?.click()}>
              {t('files.upload')}
            </Button>
            <input
              ref={input}
              type="file"
              multiple
              accept=".ttf,.otf"
              className="hidden"
              data-testid={`font-input-${slot}`}
              onChange={(event) => {
                const files = [...(event.target.files ?? [])]
                event.target.value = ''
                if (files.length > 0) onAdd(files)
              }}
            />
          </>
        ) : null}
      </div>
      {theirOwn ? (
        <div className="flex items-start gap-2">
          <Checkbox
            id={id}
            className="mt-0.5"
            checked={face.licence.embed}
            disabled={!editable}
            onCheckedChange={(checked) => onChange((next) => allowEmbedding(next, face.family, checked === true))}
          />
          <Label htmlFor={id} className="flex-col items-start gap-0.5 text-sm font-normal">
            {t('type.embed')}
            {face.licence.embed ? null : <span className="text-meta text-muted-foreground">{t('type.notEmbedded')}</span>}
          </Label>
        </div>
      ) : null}
      <RefusalNote problems={refusals.get(`type.${slot}`)} />
    </li>
  )
}

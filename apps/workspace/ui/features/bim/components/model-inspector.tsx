'use client'

import { useState, type JSX } from 'react'
import Link from 'next/link'
import { EyeOff, MessageSquarePlus, Scan } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'
import { useLocale, useTranslations } from '@/i18n'
import { bimCopy } from '@/i18n/namespaces/bim'
import { elementQuestionHref } from '../lib/element-question'
import { formatPropertyValue } from '../lib/format-value'
import { formatQuantity, isBaseQuantities, isNamedQuantity } from '../lib/quantity-display'
import type { BimUnits } from '@/lib/bim/types'
import { humaniseIfcType } from '../lib/stage-model'
import { elementName } from '../lib/model-menu'
import type { BimElementDetail } from '../hooks/use-bim-model'
import { CopyableValue } from '@/components/ui/copyable-value'
import {
  ViewerField,
  ViewerFieldGroup,
  ViewerSheet,
  type ViewerSheetCollapse,
} from './viewer'

export interface ModelInspectorProps {
  element: BimElementDetail | null
  isLoading: boolean
  error: string | null
  projectId: string | null
  modelFilename: string | null
  units?: BimUnits | null
  onClose: () => void
  onHide?: () => void
  onIsolate?: () => void
  isolated?: boolean
  sheet: { placement: 'bottom' | 'side'; collapse: ViewerSheetCollapse }
}

const HELD = 'duration-base transition-opacity ease-out inert:delay-200 inert:opacity-50 motion-reduce:transition-none'

export function ModelInspector({
  element,
  isLoading,
  error,
  projectId,
  modelFilename,
  units,
  onClose,
  onHide,
  onIsolate,
  isolated = false,
  sheet,
}: ModelInspectorProps): JSX.Element {
  const t = useTranslations(bimCopy)
  const { locale } = useLocale()

  const [last, setLast] = useState(element)
  if (!isLoading && element !== last) setLast(element)
  const held = !element && isLoading && !error ? last : null
  const shown = element ?? held

  const missing = !isLoading && !error && !element
  const title = shown ? elementName(shown) : t(missing ? 'element.notFound' : 'stage.selection.loading')

  const subtitle = shown
    ? [humaniseIfcType(shown.ifcType), shown.storeyName].filter(Boolean).join(' · ')
    : undefined

  const footer = shown && (
    <div className={cn('space-y-1', HELD)} inert={held !== null}>
      {/*
              Two verbs, and they are different verbs: hiding takes THIS out
              of the way, isolating takes everything else. Side by side
              because the reader is choosing between them, not working down a
              list.

              Only one of them is a toggle. Hiding removes the card it is
              pressed from, so there is never a hide button in a "pressed"
              state to look at; isolating leaves both the element and its card
              exactly where they were, so its button has two states and has to
              show which one it is in. Same filled ink as the dock's toggles.
            */}
      {(onHide || onIsolate) && (
        <div className="flex gap-1">
          {onIsolate && (
            <Button
              aria-pressed={isolated}
              variant="ghost"
              size="sm"
              className="aria-pressed:bg-accent aria-pressed:text-foreground flex-1 justify-start gap-2"
              onClick={onIsolate}
            >
              <Scan className="size-4" aria-hidden="true" />
              {t('stage.selection.isolate')}
            </Button>
          )}
          {onHide && (
            <Button
              variant="ghost"
              size="sm"
              className="flex-1 justify-start gap-2"
              onClick={onHide}
            >
              <EyeOff className="size-4" aria-hidden="true" />
              {t('stage.selection.hide')}
            </Button>
          )}
        </div>
      )}
      {projectId && (
        <Button asChild variant="ghost" size="sm" className="w-full justify-start gap-2">
          <Link
            href={elementQuestionHref(
              projectId,
              {
                globalId: shown.globalId,
                ifcType: shown.ifcType,
                name: shown.name,
                storeyName: shown.storeyName,
              },
              { modelFilename }
            )}
          >
            <MessageSquarePlus className="size-4" aria-hidden="true" />
            {t('stage.selection.ask')}
          </Link>
        </Button>
      )}
    </div>
  )
  const body = (
    <>
      {error && <p className="text-destructive text-xs">{t('properties.loadFailed')}</p>}

      {!error && !shown && (
        <div className="text-muted-foreground flex items-center gap-2 text-xs">
          {isLoading && <Spinner className="size-3" />}
          {isLoading ? t('stage.selection.loading') : t('element.notFound')}
        </div>
      )}

      {shown && (
        <div className={HELD} inert={held !== null} aria-busy={held !== null || undefined}>
          <div key={shown.globalId} className="arrives">
            <ViewerFieldGroup label={t('stage.selection.about')}>
              <ViewerField label={t('properties.ifcType')}>
                {humaniseIfcType(shown.ifcType)}
              </ViewerField>
              {shown.storeyName && (
                <ViewerField label={t('properties.storey')}>{shown.storeyName}</ViewerField>
              )}
              {shown.tag && <ViewerField label={t('properties.tag')}>{shown.tag}</ViewerField>}
              {shown.materials.length > 0 && (
                <ViewerField label={t('properties.materials')}>
                  {shown.materials.join(', ')}
                </ViewerField>
              )}
            </ViewerFieldGroup>

            {/* Above the fold: an area, a volume, a length are what an architect reads unprompted. */}
            {Object.entries(shown.quantities).map(([setName, quantities]) => (
              <ViewerFieldGroup key={setName} label={isBaseQuantities(setName) ? t('properties.quantities') : setName}>
                {Object.entries(quantities).map(([name, value]) => (
                  <ViewerField key={name} label={isNamedQuantity(name) ? t(`takeoff.quantityName.${name}`) : name}>
                    <span className="tabular-nums">{formatQuantity(name, value, units, locale)}</span>
                  </ViewerField>
                ))}
              </ViewerFieldGroup>
            ))}

            <ModelInspectorDetails
              element={shown}
              locale={locale}
              label={t('stage.selection.technical')}
            />
          </div>
        </div>
      )}
    </>
  )

  return (
    <ViewerSheet
      placement={sheet.placement}
      collapse={sheet.collapse}
      title={title}
      subtitle={subtitle}
      closeLabel={t('stage.selection.close')}
      onClose={onClose}
      footer={footer}
    >
      {body}
    </ViewerSheet>
  )
}

function ModelInspectorDetails({
  element,
  locale,
  label,
}: {
  element: BimElementDetail
  locale: string
  label: string
}): JSX.Element {
  const t = useTranslations(bimCopy)
  const propertySets = Object.entries(element.properties)

  return (
    <details className="border-border mt-3 border-t pt-2">
      {/* Centred by padding: a <summary> with another display loses its toggle in Safari. */}
      <summary className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/60 pointer-coarse:min-h-11 pointer-coarse:py-3.5 duration-quick cursor-pointer rounded text-xs font-medium transition-colors ease-out marker:content-none focus-visible:ring-2">
        {label}
      </summary>

      <div className="mt-2">
        <ViewerFieldGroup label={t('properties.identity')}>
          <ViewerField label={t('properties.globalId')}>
            <CopyableValue value={element.globalId} className="font-mono" />
          </ViewerField>
          {element.predefinedType && (
            <ViewerField label={t('properties.predefinedType')}>
              {element.predefinedType}
            </ViewerField>
          )}
          {element.typeName && (
            <ViewerField label={t('properties.typeName')}>{element.typeName}</ViewerField>
          )}
        </ViewerFieldGroup>

        {element.classifications.length > 0 && (
          <ViewerFieldGroup label={t('properties.classifications')}>
            {element.classifications.map((classification) => (
              <ViewerField
                key={`${classification.system}-${classification.identification}`}
                label={classification.system ?? '—'}
              >
                {[classification.identification, classification.name].filter(Boolean).join(' ') ||
                  '—'}
              </ViewerField>
            ))}
          </ViewerFieldGroup>
        )}

        {propertySets.map(([setName, properties]) => (
          <ViewerFieldGroup key={setName} label={setName}>
            {Object.entries(properties).map(([name, value]) => (
              <ViewerField key={name} label={name}>
                {formatPropertyValue(value, locale)}
              </ViewerField>
            ))}
          </ViewerFieldGroup>
        ))}
      </div>
    </details>
  )
}

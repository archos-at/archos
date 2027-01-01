'use client'

import type { ComponentProps, JSX, ReactNode } from 'react'
import { MessageSquarePlus, Pencil, Ruler, type LucideIcon } from 'lucide-react'
import { BrandMarkIcon } from '@/components/ui/brand-mark-icon'
import { RailTool, ToolbarRail } from '@/components/ui/toolbar-rail'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { holds, type FileTool, type FileViewState } from '../../lib/file-view-machine'

type BarTool = Exclude<FileTool, 'room' | 'region'>

const WORDS: ReadonlyArray<{ tool: BarTool; copy: 'measure' | 'annotate' | 'ask'; icon: LucideIcon; testId: string; attr: string }> = [
  { tool: 'measure', copy: 'measure', icon: Ruler, testId: 'plan-tool-measure', attr: 'drawing-measure-open' },
  { tool: 'point', copy: 'annotate', icon: MessageSquarePlus, testId: 'inline-annotate', attr: 'inline-annotate' },
  { tool: 'ask', copy: 'ask', icon: BrandMarkIcon, testId: 'plan-tool-ask', attr: 'plan-tool-ask' },
]

export const offersWords = (offered: ReadonlySet<FileTool>): boolean => WORDS.some(({ tool }) => offered.has(tool))

/** The plan's tools in the shared rail; the armed one's „?“ stands beside it. */
export function PlanTools({
  offered,
  view,
  onArm,
  refused = {},
  help = {},
  onDraw,
  run,
}: {
  offered: ReadonlySet<FileTool>
  view: FileViewState
  onArm: (tool: FileTool) => void
  refused?: Partial<Record<BarTool, string>>
  help?: Partial<Record<BarTool, ReactNode>>
  onDraw?: () => void
  run?: ComponentProps<typeof ToolbarRail>['run']
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const words = WORDS.filter(({ tool }) => offered.has(tool))
  if (words.length === 0) return null
  return (
    <ToolbarRail run={run} label={t('preview.drawingTools.label')} data-testid="plan-tools">
      {words.map(({ tool, copy, icon, testId, attr }) => (
        <RailTool
          key={tool}
          label={t(`preview.drawingTools.${copy}`)}
          hint={t(`preview.drawingTools.hint.${copy}`)}
          icon={icon}
          armed={holds(view, tool)}
          refused={refused[tool]}
          beside={holds(view, tool) ? help[tool] : null}
          onClick={() => onArm(tool)}
          data-testid={testId}
          data-attr={attr}
        />
      ))}
      {onDraw && (
        <RailTool
          label={t('preview.drawings.draw')}
          hint={t('preview.drawings.drawHint')}
          icon={Pencil}
          onClick={onDraw}
          data-testid="plan-tool-draw"
          data-attr="plan-tool-draw"
        />
      )}
    </ToolbarRail>
  )
}

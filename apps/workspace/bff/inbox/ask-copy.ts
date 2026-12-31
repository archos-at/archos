import { isLocale, defaultLocale } from '@/i18n/config'
import { workOperationsCopy } from '@/i18n/namespaces/work-operations'
import { getByPath, type Translator } from '@/i18n/translate'
import { CONNECTOR_CALL_OPERATION } from '@/shared/cards/connector-call'
import { OPERATION_WORDING } from '@/shared/operation-wording'
import type { InboxProposalAsk } from './types'

function operationName(operation: string, locale: string | undefined): string | null {
  const phrase = OPERATION_WORDING[operation]?.phrase
  const words = workOperationsCopy.messages[locale && isLocale(locale) ? locale : defaultLocale]
  const name = phrase ? getByPath(words, `${phrase}.name`) : null
  return typeof name === 'string' ? name : null
}

function serviceName({ service, act }: InboxProposalAsk, t: Translator): string {
  if (!service) return t('inbox.ask.anyService')
  if (!act) return t('inbox.ask.service', { service })
  return act.thing && act.verb !== 'search'
    ? t(`inbox.ask.toolWith.${act.verb}`, { service, thing: t(`inbox.ask.toolThing.${act.thing}`) })
    : t(`inbox.ask.tool.${act.verb}`, { service })
}

const MONTH = /^(\d{4})-(\d{2})$/

/** The change itself in one line, such as „Ordner Behörde anlegen“; null where nothing can be said about it. */
export function askTitle(ask: InboxProposalAsk, variant: string | null, t: Translator, locale?: string): string | null {
  const names = ask.names.length === 0 ? null : ask.more > 0 ? t('inbox.ask.more', { names: ask.names.join(', '), count: ask.more }) : ask.names.join(', ')
  const to = ask.to?.replace(MONTH, '$2/$1') ?? null
  const words = ask.words ? t('inbox.ask.quote', { words: ask.words }) : null
  if (ask.turn && names) return t(`inbox.ask.turn.${ask.turn}`, { names })
  if (ask.operation) {
    const what =
      ask.operation === CONNECTOR_CALL_OPERATION
        ? serviceName(ask, t)
        : operationName(ask.operation, locale)
    if (!what) return null
    const about = [[names, to].filter(Boolean).join(' → '), words].filter(Boolean).join(', ')
    return about ? t('inbox.ask.about', { what, about }) : what
  }
  if (variant === 'memory') return words && t('inbox.ask.memory', { words })
  if (!names) return null
  switch (variant) {
    case 'move':
      return to ? t('inbox.ask.move', { names, to }) : t('inbox.ask.moveOut', { names })
    case 'rename':
      return to && t('inbox.ask.rename', { names, to })
    case 'create_folder':
      return to ? t('inbox.ask.createFolderIn', { names, to }) : t('inbox.ask.createFolder', { names })
    case 'assign':
      return to && t('inbox.ask.assign', { names, to })
    case 'project_profile':
      return t('inbox.ask.projectProfile', { names })
    case 'office_shelf_norm':
      return t('inbox.ask.officeShelfNorm', { names })
    default:
      return null
  }
}

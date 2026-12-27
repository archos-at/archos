'use client'

import { useCallback, useDeferredValue, useMemo, useState, type JSX } from 'react'
import { X } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { useIssuePeople } from '@/components/project-issue/issue-fields'
import { Checkbox } from '@/components/ui/checkbox'
import { WhileOpen } from '@/components/ui/while-open'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { decideQuestion, recordDecision } from '@/lib/project-decisions/client'
import { MAX_ATTACHED_AT_ONCE } from '@/lib/project-decisions/vocabulary'
import type { DecisionView } from '@/lib/project-decisions/view'
import { DECISION_REFUSAL, MAX_DECISION_REASON } from '@/lib/project-decisions/wire'
import { useDecisionSuggestion } from '../hooks/use-decision-suggestion'
import { useDecisionWrite } from '../hooks/use-decision-write'
import { deciderFields, deciderMissing, holdsWhen, MYSELF, UNSAID, type Decider } from '../lib/decider'
import { isFolderChoice } from '../lib/folders'
import { coversAll, MOST_BESIDE, namesOutside, sameMatter, type SameMatter } from '../lib/log'
import { AlreadyHolds } from './already-holds'
import { AttachDialog, DocumentGlyph, type Attachable } from './attach-dialog'
import { DecisionWindow } from './decision-window'
import { DecidedOnRow, DeciderRow, FormRow, PartRow, SentenceField, TextRow, FolderChoiceRow } from './form-rows'
import { WhichHolds } from './which-holds'

/** Something new, the answer to an open question, or the sentence that takes an earlier one's place. */
export type Recording = { kind: 'new'; folder: string | null; /** What no longer holds, for the one who says what does. */ after?: DecisionView } | { kind: 'answer'; question: DecisionView } | { kind: 'change'; earlier: DecisionView }

interface Draft {
  statement: string
  /** Null until the person says. */
  decider: Decider | null
  folder: string | null
  appliesTo: string | null
  changes: string | null
  decidedOn: string | null
  reason: string
  internal: boolean
  attached: readonly Attachable[]
}

const draftOf = (recording: Recording): Draft => {
  const earlier = recording.kind === 'change' ? recording.earlier : null
  const about = recording.kind === 'new' ? recording.after : earlier
  return {
    statement: earlier?.statement ?? '',
    decider: null,
    folder: recording.kind === 'new' ? recording.folder : (earlier?.folder ?? null),
    appliesTo: about?.appliesTo ?? null,
    changes: earlier?.id ?? null,
    decidedOn: null,
    reason: '',
    internal: about?.internal ?? false,
    attached: [],
  }
}

export function RecordDialog({
  open,
  projectId,
  collectionName,
  recording,
  decisions,
  folders,
  parts,
  leads,
  readAgain,
  onRecorded,
  onClose,
}: {
  open: boolean
  projectId: string
  collectionName: string | undefined
  recording: Recording
  decisions: readonly DecisionView[]
  folders: readonly string[]
  parts: readonly string[]
  leads: boolean
  readAgain: () => Promise<void>
  onRecorded: (decision: DecisionView) => void
  onClose: () => void
}): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const { busy, refused, run } = useDecisionWrite(readAgain)
  /** Made with the window, so a second press of the same sentence records nothing twice. */
  const [newDecisionId] = useState(() => crypto.randomUUID())
  const [first] = useState(() => draftOf(recording))
  const [draft, setDraft] = useState(first)
  const [picked, setPicked] = useState<Partial<Pick<Draft, 'folder' | 'appliesTo'>>>({})
  const [more, setMore] = useState(first.internal)
  const [attaching, setAttaching] = useState(false)
  const [asked, setAsked] = useState<readonly SameMatter[] | null>(null)
  const [readersAsked, setReadersAsked] = useState(false)
  if (refused === DECISION_REFUSAL.sayWhoReads && !readersAsked) {
    setReadersAsked(true)
    setMore(true)
  }
  const set = (change: Partial<Draft>): void => setDraft((was) => ({ ...was, ...change }))

  const pick = (own: typeof picked): void => {
    setPicked((was) => ({ ...was, ...own }))
    set(own)
  }
  const placedLike = (earlier: Pick<SameMatter, 'folder' | 'appliesTo'> | undefined): Pick<Draft, 'folder' | 'appliesTo'> => ({ folder: earlier?.folder ?? first.folder, appliesTo: earlier ? earlier.appliesTo : first.appliesTo, ...picked })

  const answers = recording.kind === 'answer'
  const [read, setRead] = useState(recording.kind === 'answer' ? recording.question : recording.kind === 'change' ? recording.earlier : null)
  const now = read && decisions.find(({ id }) => id === read.id)
  if (read && now && refused !== null && now.revision > read.revision) setRead(now)
  const question = answers ? read : null
  const earlier = answers ? null : read
  const loaded = useIssuePeople(projectId, true)
  const people = loaded.people.length > 0 ? loaded : { ...loaded, people: [MYSELF] }
  const me = people.people.find(({ you }) => you)
  const mine = me !== undefined && (!earlier || me.userId === earlier.decidedByUserId)
  const decider: Decider = draft.decider ?? (mine ? { kind: 'member', ...me } : UNSAID)
  const isQuestion = decider.kind === 'open'
  const statement = draft.statement.trim()
  const reason = draft.reason.trim() ? { reason: draft.reason.trim() } : {}
  const decided = { ...deciderFields(decider), ...(draft.decidedOn && { decidedOn: draft.decidedOn }) }

  const typed = useDeferredValue(statement)
  const ended = recording.kind === 'new' && recording.after?.confirmedByUserId ? recording.after : null
  const holding = useMemo(() => decisions.filter(({ id, standing }) => standing === 'confirmed' && id !== ended?.id), [decisions, ended?.id])
  const folderToAskAbout = recording.kind === 'new' && recording.after ? null : draft.folder
  const aModelMayRead = recording.kind === 'new' && !recording.after && !isQuestion && !draft.internal
  const hint = useDecisionSuggestion(projectId, aModelMayRead ? statement : '')
  const matters = useCallback(
    (said: { statement: string; appliesTo: string | null; folder: string | null }): SameMatter[] => {
      const contradicted = hint.conflicts.flatMap((id) => holding.find((one) => one.id === id) ?? []).filter((one) => coversAll(said, one))
      const alike = sameMatter(holding, { id: newDecisionId, ...said, folder: contradicted.length > 0 ? null : said.folder }).filter(({ id }) => !hint.conflicts.includes(id))
      return [...contradicted, ...alike].slice(0, MOST_BESIDE)
    },
    [hint, holding, newDecisionId]
  )
  const beside = useMemo(() => {
    if (recording.kind !== 'new' || typed === '') return []
    const near = matters({ statement: typed, appliesTo: null, folder: folderToAskAbout })
    const chosen = holding.find(({ id }) => id === draft.changes)
    return chosen && !near.some(({ id }) => id === chosen.id) ? [chosen, ...near] : near
  }, [recording.kind, typed, holding, matters, draft.changes, folderToAskAbout])
  const candidates = (earlier ? [earlier] : beside).filter((one) => coversAll(draft, one))
  const changes = candidates.find(({ id }) => id === draft.changes)?.id ?? null
  const write = async (replaced: string | null, place: Pick<Draft, 'folder' | 'appliesTo'>, besides: readonly SameMatter[] = []): Promise<DecisionView> => {
    if (question) return decideQuestion(projectId, question.id, { revision: question.revision, statement, ...decided, ...reason })
    const appliesTo = place.appliesTo?.trim()
    const folder = place.folder?.trim()
    const replaces = isQuestion ? [] : [...(ended && coversAll(place, ended) ? [ended.id] : []), ...(replaced ? [replaced] : [])]
    return recordDecision(projectId, {
      newDecisionId,
      statement,
      ...(isQuestion ? { open: true } : decided),
      ...(folder && { folder }),
      ...(appliesTo && { appliesTo }),
      ...reason,
      ...(replaces.length > 0 && { replaces }),
      ...(besides.length > 0 && { beside: besides.map(({ id }) => id) }),
      ...((draft.internal || readersAsked) && { internal: draft.internal }),
      ...(draft.attached.length > 0 && { documentIds: draft.attached.map(({ id }) => id) }),
    })
  }
  const ready = statement !== '' && (statement !== earlier?.statement || draft.appliesTo !== earlier.appliesTo) && !deciderMissing(decider) && isFolderChoice(draft.folder)
  const holdsAtOnce = !isQuestion && holdsWhen(decider, leads) === 'holdsNow'
  const unsettled = recording.kind === 'new' && holdsAtOnce && changes === null ? matters({ statement, appliesTo: draft.appliesTo, folder: folderToAskAbout }) : []
  const save = async (answered?: { replaced: SameMatter | null }): Promise<void> => {
    if (!ready || busy) return
    if (!answered && unsettled.length > 0) return setAsked(unsettled)
    const saved = await run(() => write(answered?.replaced?.id ?? changes, answered?.replaced ? placedLike(answered.replaced) : draft, answered?.replaced === null ? (asked ?? []) : []))
    setAsked(null)
    if (!saved) return
    onRecorded(saved)
    onClose()
  }

  const willHold = isQuestion ? t('record.staysOpen') : t(`record.${holdsWhen(decider, leads)}`, { name: decider.kind === 'member' ? decider.name : '' })
  const whoReads = (): string => {
    if (!draft.internal) return t('record.allRead')
    if (decider.kind === 'member' && !decider.you) return t('record.twoRead', { name: decider.name })
    return t(holdsWhen(decider, leads) === 'holdsOnceLead' ? 'record.leadReads' : 'record.onlyYouRead')
  }
  const decidedOnRow = <DecidedOnRow value={draft.decidedOn} onChange={(decidedOn) => set({ decidedOn })} />
  const before = recording.kind === 'new' ? recording.after : earlier
  const about = question ? question.statement : before ? t('record.insteadOf', { statement: before.statement }) : draft.folder ? t('record.intoFolder', { folder: draft.folder }) : null
  return (
    <DecisionWindow
      open={open}
      testId="decision-record"
      title={t('record.title')}
      about={about}
      save={t('record.save')}
      busy={busy}
      refused={refused}
      dirty={JSON.stringify(draft) !== JSON.stringify(first)}
      ready={ready}
      onSave={() => void save()}
      onClose={onClose}
      questionFirst={
        asked ? (
          <WhichHolds statement={statement} already={asked} busy={busy} onPick={(replaced) => void save({ replaced })} onBack={() => setAsked(null)} />
        ) : null
      }
    >
      <SentenceField label={t(isQuestion ? 'record.placeholderOpen' : 'record.placeholder')} value={draft.statement} onChange={(next) => set({ statement: next })} onSubmit={() => void save()} />
      <Arrival>
        {beside.length > 0 && !isQuestion && (
          <AlreadyHolds
            beside={beside.map(({ id, ...one }) => ({ ...one, decisionId: id }))}
            appliesTo={draft.appliesTo}
            mayReplace
            replaced={changes}
            onReplace={(next) => set({ changes: next, ...placedLike(beside.find(({ id }) => id === next)) })}
          />
        )}
      </Arrival>
      <div className="mt-8 flex flex-col">
        <DeciderRow people={people} names={namesOutside(decisions)} value={decider} onChange={(next) => set({ decider: next })} mayStayOpen={recording.kind === 'new'} />
        {decider.kind === 'outside' && decidedOnRow}
        {!answers && <FolderChoiceRow names={folders} value={draft.folder} suggested={picked.folder === undefined && draft.folder === null ? hint.folder : null} onChange={(folder) => pick({ folder })} />}
        {!answers && (more || parts.length > 0 || draft.changes !== null) && <PartRow names={parts} value={draft.appliesTo} onChange={(appliesTo) => pick({ appliesTo })} />}
        {more ? (
          <>
            {!isQuestion && decider.kind !== 'outside' && decidedOnRow}
            <TextRow label={t('fields.reason')} value={draft.reason} onChange={(next) => set({ reason: next })} maxLength={MAX_DECISION_REASON} testId="decision-reason" />
            {!answers && (
              <FormRow label={t('fields.internal')} htmlFor="decision-internal">
                <Checkbox id="decision-internal" checked={draft.internal} onCheckedChange={(checked) => set({ internal: checked === true })} data-testid="decision-internal" />
              </FormRow>
            )}
          </>
        ) : null}
        {draft.attached.map((document) => (
          <div key={document.id} className="flex min-h-12 items-center gap-2 border-t" data-testid="decision-record-attached">
            <DocumentGlyph isPage={document.isPage} />
            <span className="min-w-0 flex-1 truncate text-sm pointer-coarse:text-base">{document.name}</span>
            <Button type="button" variant="ghost" size="icon" className="-mr-2.5" aria-label={t('menu.takeOff', { name: document.name })} onClick={() => set({ attached: draft.attached.filter(({ id }) => id !== document.id) })} data-attr="decision-record-take-off">
              <X aria-hidden />
            </Button>
          </div>
        ))}
        <div className="flex items-center gap-1 border-t pt-1">
          {!more && (
            <Button type="button" variant="ghost" size="sm" className="text-muted-foreground -ml-3.5" onClick={() => setMore(true)} data-attr="decision-more" data-testid="decision-more">
              {t('record.more')}
            </Button>
          )}
          {!answers && (
            <Button type="button" variant="ghost" size="sm" className={more ? 'text-muted-foreground -ml-3.5' : 'text-muted-foreground'} onClick={() => setAttaching(true)} data-attr="decision-record-attach" data-testid="decision-record-attach">
              {t('record.attach')}
            </Button>
          )}
        </div>
        <p className="text-muted-foreground pt-4 text-sm" data-testid="decision-will-hold">
          {whoReads()} {willHold} {earlier && changes === null && t('record.bothHold')}
        </p>
      </div>
      <WhileOpen value={attaching || null}>
        {(_, showing) => (
          <AttachDialog
            open={showing}
            projectId={projectId}
            collectionName={collectionName}
            room={MAX_ATTACHED_AT_ONCE - draft.attached.length}
            holding={new Set(draft.attached.map(({ id }) => id))}
            onPick={(picked) => {
              setDraft((was) => ({ ...was, attached: [...was.attached, ...picked] }))
              setAttaching(false)
            }}
            onClose={() => setAttaching(false)}
          />
        )}
      </WhileOpen>
    </DecisionWindow>
  )
}

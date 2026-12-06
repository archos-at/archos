import { describe, expect, test } from 'vitest'
import { translatorFor } from '@/i18n/namespace'
import { chatCopy } from '@/i18n/namespaces/chat'
import { sanitizeThinkingSteps, type StoredAction } from '@/lib/conversations/message-provenance'
import {
  foldScene,
  manyCallsScene,
  mockupScene,
  northStarLiveScene,
  northStarScene,
} from '@/test-utils/work-list-scenes'
import { storedSteps } from '@/test-utils/wire-v2-steps'
import {
  allRows,
  callIdsByDocument,
  foldRows,
  hasActions,
  isLinked,
  limitRows,
  prefetchRounds,
  workKind,
  workRounds,
  type WorkRow,
} from './work-list'
import {
  breadcrumb,
  firstPage,
  pageRange,
  quoteQuery,
  regionWords,
  settledHead,
  workParts,
  workPartsText,
} from './work-sentence'
import { normalizeFileName } from './citations'

const NB = '\u00A0'

describe('the fold of an action', () => {
  test('STARTED makes the running row, FINISHED replaces it by id and keeps the start', () => {
    const started = foldScene(northStarLiveScene()).find((step) => step.id === 'action:4')!
    expect(started).toMatchObject({
      kind: 'action',
      isComplete: false,
      round: 2,
      action: { verb: 'read', status: 'running' },
    })
    const settled = foldScene(northStarScene())
    expect(settled.filter((step) => step.id === 'action:4')).toHaveLength(1)
    const read = settled.find((step) => step.id === 'action:4')!
    expect(read).toMatchObject({
      isComplete: true,
      action: {
        verb: 'read',
        status: 'ok',
        target: 'Einreichplan EG.pdf',
        pages: '2-3',
        elapsedMs: 900,
      },
    })
    expect(Date.parse(read.timestamp)).toBe(Date.UTC(2026, 9, 22, 10, 0, 0) + 2600)
  })

  test('a finish that arrives alone began elapsed_ms before it', () => {
    const [row] = storedSteps([
      {
        id: 'a',
        call_id: 'c',
        kind: 'action',
        verb: 'list',
        status: 'ok',
        round: 0,
        elapsed_ms: 500,
        counts: { files: 3 },
      },
    ])
    expect(Date.parse(row.timestamp)).toBe(1_759_000_000_000 + 10 - 500)
    expect(row.action?.counts).toEqual({ files: 3 })
  })

  test('survives the sanitizer a reload goes through, and drops what is not a verb', () => {
    const steps = foldScene(northStarScene())
    const kept = sanitizeThinkingSteps(JSON.parse(JSON.stringify(steps)))!
    expect(kept.filter((step) => step.kind === 'action').map((step) => step.action)).toEqual(
      steps.filter((step) => step.kind === 'action').map((step) => step.action)
    )
    expect(kept[0].timestamp).toBe(steps[0].timestamp)
    const bad = sanitizeThinkingSteps([
      { ...steps[0], action: { ...steps[0].action, verb: 'delete' } },
    ])!
    expect(bad[0].action).toBeUndefined()
  })

  test('the call id rides the action and the sources it returned, through the fold and a reload', () => {
    const steps = foldScene(mockupScene())
    const read = steps.find((step) => step.id === 'call:c4')!
    const sources = steps.find((step) => step.id === 'sources:call:c4')!
    expect(read.callId).toBe('call:c4')
    expect(sources.callId).toBe('call:c4')
    const kept = sanitizeThinkingSteps(JSON.parse(JSON.stringify(steps)))!
    expect(kept.find((step) => step.id === 'call:c4')!.callId).toBe('call:c4')
    expect(kept.find((step) => step.id === 'sources:call:c4')!.callId).toBe('call:c4')
    const [status] = sanitizeThinkingSteps([{ ...steps[0], kind: 'status', callId: 'x' }])!
    expect(status.callId).toBeUndefined()
    const [long] = sanitizeThinkingSteps([{ ...read, callId: 'x'.repeat(200) }])!
    expect(long.callId).toHaveLength(64)
  })

  test('the prefetch flag of round 0 survives the fold and a reload', () => {
    const steps = foldScene(mockupScene())
    expect(prefetchRounds(steps)).toEqual(new Set([0]))
    expect(prefetchRounds(sanitizeThinkingSteps(JSON.parse(JSON.stringify(steps)))!)).toEqual(
      new Set([0])
    )
  })
})

describe('workRounds', () => {
  const rounds = workRounds(foldScene(northStarScene()))

  test('groups calls into rounds in the order they started; no time is kept', () => {
    expect(rounds.map((round) => [round.round, round.rows.map((row) => row.action.verb)])).toEqual([
      [1, ['search', 'list', 'search']],
      [2, ['read', 'look']],
    ])
    expect(rounds.every((round) => !round.running && round.more.length === 0)).toBe(true)
    expect(Object.keys(rounds[0].rows[0])).not.toContain('leftPercent')
  })

  test('the look step joins the look row of its round; none is left over', () => {
    const look = rounds[1].rows.find((row) => row.action.verb === 'look')!
    expect(look.looks).toHaveLength(1)
    expect(rounds[1].strayLooks).toEqual([])
  })

  test('a live round has running rows', () => {
    const live = workRounds(foldScene(northStarLiveScene()))
    expect(live[0].running).toBe(false)
    expect(live[1].running).toBe(true)
    expect(live[1].rows.every((row) => row.running)).toBe(true)
  })

  test('the decision’s prefetch draws no row: its round is no step', () => {
    const steps = foldScene(mockupScene())
    expect(workRounds(steps).map((round) => round.round)).toEqual([1, 2])
    expect(
      workRounds(steps)
        .flatMap(allRows)
        .map((row) => row.id)
    ).not.toContain('call:p0')
  })

  test('a call without a round after the prefetch stays visible: the next round takes it, else one of its own', () => {
    const prefetch = [
      { id: 'status:retrieval:0', kind: 'retrieval', round: 0, key: 'status.retrieval.withQuery', values: {}, prefetch: true },
      { id: 'p0', call_id: 'p0', kind: 'action', verb: 'search', round: 0, query: 'x', status: 'ok' },
    ]
    const roundless = { id: 'w', call_id: 'w', kind: 'action', verb: 'workspace', target: 'task-list', status: 'ok' }
    const alone = workRounds(storedSteps([...prefetch, roundless]))
    expect(alone.map((round) => [round.round, round.rows.map((row) => row.id)])).toEqual([[1, ['w']]])
    const followed = workRounds(
      storedSteps([
        ...prefetch,
        roundless,
        { id: 'r', call_id: 'r', kind: 'action', verb: 'read', round: 1, target: 'a.pdf', status: 'ok' },
      ])
    )
    expect(followed.map((round) => [round.round, round.rows.map((row) => row.id)])).toEqual([
      [1, ['w', 'r']],
    ])
    expect(followed.flatMap(allRows).map((row) => row.id)).not.toContain('p0')
  })

  test('a call without a round after a model round sits in that round', () => {
    const rounds = workRounds(
      storedSteps([
        { id: 'r', call_id: 'r', kind: 'action', verb: 'read', round: 1, target: 'a.pdf', status: 'ok' },
        { id: 'w', call_id: 'w', kind: 'action', verb: 'workspace', target: 'task-list', status: 'ok' },
      ])
    )
    expect(rounds.map((round) => [round.round, round.rows.map((row) => row.id)])).toEqual([[1, ['r', 'w']]])
  })

  test('a call left running when its turn ended ranks with the empty ones, not the found', () => {
    const steps = storedSteps(
      (['search', 'list', 'web', 'law', 'model', 'read'] as const).map((verb, index) => ({
        id: index === 5 ? 'f' : verb,
        call_id: verb,
        kind: 'action',
        verb,
        round: 1,
        query: 'x',
        target: 'a.pdf',
        status: index === 5 ? 'running' : 'ok',
      }))
    )
    const [round] = workRounds(steps)
    expect(round.rows[0].id).toBe('f')
    expect(round.rows[0].running).toBe(false)
  })

  test('every row carries its call id', () => {
    const [first] = workRounds(foldScene(mockupScene()))
    expect(first.rows.map((row) => row.callIds)).toEqual([['call:c1'], ['call:c2'], ['call:c3']])
  })

  test('a turn without actions has no work list', () => {
    expect(
      hasActions(storedSteps([{ id: 't', kind: 'tool', tool: 'list_files', status: 'ok' }]))
    ).toBe(false)
    expect(hasActions(foldScene(northStarScene()))).toBe(true)
  })
})

describe('a busy step stays readable', () => {
  const row = (
    id: string,
    verb: StoredAction['verb'],
    status: StoredAction['status'] = 'ok',
    hits = 1
  ): WorkRow => ({
    id,
    action: { verb, status, counts: { hits } },
    running: false,
    callIds: [id],
    looks: [],
  })

  test('three or more settled calls of one kind fold into one row, at the first one’s place, counts summed', () => {
    const folded = foldRows([
      row('a', 'read'),
      row('s', 'search'),
      row('b', 'read', 'ok', 2),
      row('c', 'read', 'ok', 3),
    ])
    expect(folded.map((r) => r.id)).toEqual(['a', 's'])
    expect(folded[0].fold).toEqual({ count: 3, counts: { hits: 6 } })
    expect(folded[0].callIds).toEqual(['a', 'b', 'c'])
  })

  test('two of a kind stay two; a call that failed or found nothing never folds', () => {
    expect(foldRows([row('a', 'read'), row('b', 'read')])).toHaveLength(2)
    expect(
      foldRows([row('a', 'read', 'empty'), row('b', 'read', 'empty'), row('c', 'read', 'empty')])
    ).toHaveLength(3)
  })

  test('more than five rows: the worst three in view, the rest folded', () => {
    const rows = [
      row('ok1', 'search'),
      row('ok2', 'web'),
      row('empty', 'law', 'empty'),
      row('ok3', 'list'),
      row('err', 'lookup', 'error'),
      row('ok4', 'model'),
    ]
    const { rows: shown, more } = limitRows(rows)
    expect(shown.map((r) => r.id)).toEqual(['err', 'empty', 'ok1'])
    expect(more.map((r) => r.id)).toEqual(['ok2', 'ok3', 'ok4'])
    expect(limitRows(rows.slice(0, 5)).more).toEqual([])
  })

  test('the many-calls scene: ×7 reads, the empty search first, „+N weitere“', () => {
    const [round] = workRounds(foldScene(manyCallsScene()))
    expect(round.rows[0].action.status).toBe('empty')
    expect(round.rows).toHaveLength(3)
    const reads = allRows(round).find((r) => r.action.verb === 'read')!
    expect(reads.fold?.count).toBe(7)
    expect(round.more.length).toBe(4)
  })

  test('a step is named by what its calls did', () => {
    const [first, second] = workRounds(foldScene(mockupScene()))
    expect(workKind(first)).toBe('search')
    expect(workKind(second)).toBe('read')
  })

  test('a step that reads a drawing and measures on it is named for both', () => {
    const action = (id: string, verb: string) => ({
      id: `action:${id}`,
      call_id: id,
      kind: 'action',
      round: 0,
      verb,
      status: 'ok',
      target: 'Grundriss EG.pdf',
    })
    const [both] = workRounds(storedSteps([action('r', 'read'), action('m', 'measure')]))
    const [measuring] = workRounds(storedSteps([action('m', 'measure')]))
    expect(workKind(both)).toBe('readMeasure')
    expect(workKind(measuring)).toBe('measure')
    expect(translatorFor(chatCopy, 'de')(`thinking.work.kind.${workKind(both)}`)).toBe('Lesen und Messen')
  })
})

describe('the link between rows and cards', () => {
  test('a document maps to the calls whose sources named it; the prefetch’s own hit too', () => {
    const calls = callIdsByDocument(foldScene(mockupScene()), normalizeFileName)
    expect(calls.get(normalizeFileName('Einreichplan EG.pdf'))).toEqual(['call:c4'])
    expect(calls.get(normalizeFileName('Brandschutzkonzept.pdf'))).toEqual(['call:c1'])
    expect(calls.get(normalizeFileName('oib-rl_2_ausgabe_mai_2023.pdf'))).toEqual(['call:p0'])
  })

  test('a sources step stored before call ids links nothing', () => {
    const steps = foldScene(mockupScene()).map((step) => ({ ...step, callId: undefined }))
    expect(callIdsByDocument(steps, normalizeFileName).size).toBe(0)
  })

  test('linked means sharing a call; nothing is linked without a selection or a call id', () => {
    const selection = { key: 'row', callIds: ['a', 'b'] }
    expect(isLinked(selection, ['b'])).toBe(true)
    expect(isLinked(selection, ['c'])).toBe(false)
    expect(isLinked(selection, [])).toBe(false)
    expect(isLinked(null, ['a'])).toBe(false)
  })
})

describe('workParts', () => {
  const t = translatorFor(chatCopy, 'de')
  const text = (action: StoredAction, options?: Parameters<typeof workParts>[2]) =>
    workPartsText(workParts(t, action, options))

  test('a search: the verb with its mode and where it looked, what it found; the query only beneath', () => {
    expect(
      workParts(t, {
        verb: 'search',
        status: 'ok',
        mode: 'exact',
        shelf: 'project',
        query: 'Brandabschnitt',
        counts: { hits: 14, documents: 3, searched: 41 },
      })
    ).toEqual({
      verb: 'Sucht wörtlich',
      object: 'im Projekt',
      detail: '„Brandabschnitt“',
      result: `14${NB}Treffer in 3${NB}Dokumenten`,
      tone: 'ok',
    })
    expect(text({ verb: 'search', status: 'ok', query: 'Fläche', counts: { hits: 1 } })).toBe(
      `Sucht in den Dokumenten: 1${NB}Treffer – „Fläche“`
    )
  })

  test('a search in one document that found nothing says where it looked', () => {
    expect(
      workParts(t, {
        verb: 'search',
        status: 'empty',
        target: 'OIB-RL 2, Ausgabe 2023',
        query: 'Brandabschnitt Tiefgarage',
      })
    ).toEqual({
      verb: 'Sucht in',
      object: 'OIB\u2011RL 2, Ausgabe 2023',
      detail: '„Brandabschnitt Tiefgarage“',
      result: 'kein Treffer',
      tone: 'empty',
    })
  })

  test('a listing is a breadcrumb with its counts', () => {
    expect(
      text({
        verb: 'list',
        status: 'ok',
        target: '03 Einreichung/Pläne',
        counts: { files: 12, folders: 2 },
      })
    ).toBe(`Öffnet 03 Einreichung › Pläne: 12${NB}Dateien, 2${NB}Ordner`)
    expect(breadcrumb('a\\b/c')).toBe('a › b › c')
  })

  test('read and look give pages typeset, or a Punkt; a look its place and its reading', () => {
    expect(
      text({ verb: 'read', status: 'ok', target: 'EG.pdf', pages: '2-3', counts: { hits: 2 } })
    ).toBe(`Liest EG, S.${NB}2–3: 2${NB}Stellen`)
    expect(text({ verb: 'read', status: 'ok', target: 'OIB-RL 2', pages: 'Pkt. 3.5' })).toBe(
      `Liest OIB\u2011RL 2, Pkt.${NB}3.5`
    )
    expect(
      text(
        { verb: 'look', status: 'ok', target: 'EG.pdf', pages: '2' },
        { where: 'oben rechts', reading: 'BA 2: 1.420 m²' }
      )
    ).toBe(`Betrachtet EG, S.${NB}2, oben rechts: BA 2: 1.420 m²`)
    expect(
      workParts(t, { verb: 'look', status: 'ok', target: 'EG.pdf' }, { reading: 'x'.repeat(80) })
        .result
    ).toBe('')
    expect(pageRange('2-3')).toBe('2–3')
    expect(firstPage('Pkt. 3.5')).toBeNull()
    expect(firstPage('2-3')).toBe(2)
  })

  test('the corpus verbs say where they search; the question the model asked is only the detail beneath', () => {
    expect(workParts(t, { verb: 'law', status: 'ok', query: 'Welche Bestimmungen gelten?' })).toMatchObject({
      verb: '',
      object: 'Sucht im RIS',
      detail: '„Welche Bestimmungen gelten?“',
    })
    expect(text({ verb: 'law', status: 'ok', target: 'Wiener Garagengesetz', query: 'Stellplätze' })).toBe(
      'Sucht im RIS: Wiener Garagengesetz – „Stellplätze“'
    )
    expect(text({ verb: 'web', status: 'ok', query: 'ÖNORM B 3806', counts: { hits: 6 } })).toBe(
      `Sucht im Web: 6${NB}Treffer – „ÖNORM B 3806“`
    )
    expect(text({ verb: 'lookup', status: 'ok', query: 'Tiefgarage' })).toBe(
      'Sucht in anderen Projekten – „Tiefgarage“'
    )
    const tEn = translatorFor(chatCopy, 'en')
    const textEn = (action: StoredAction) => workPartsText(workParts(tEn, action))
    expect(textEn({ verb: 'law', status: 'ok', query: 'Garagengesetz' })).toBe(
      'Searches the RIS – “Garagengesetz”'
    )
    expect(textEn({ verb: 'web', status: 'ok', query: 'ÖNORM' })).toBe('Searches the web – “ÖNORM”')
  })

  test('a model query or a workspace operation says what it worked on, never the operation it ran', () => {
    expect(workParts(t, { verb: 'model', status: 'ok', query: 'count IfcWall' })).toEqual({
      verb: '',
      object: 'Fragt das Gebäudemodell ab',
      result: '',
      tone: 'ok',
    })
    expect(text({ verb: 'workspace', status: 'ok', target: 'task-list' })).toBe(
      'Arbeitet im Arbeitsbereich'
    )
  })

  test('the other verbs', () => {
    expect(workParts(t, { verb: 'read', status: 'ok' })).toMatchObject({
      verb: '',
      object: 'Liest ein Dokument',
    })
  })

  test('status is a word: running, no hit, nothing found, failed', () => {
    expect(
      workParts(t, { verb: 'search', status: 'running', query: 'x' }, { running: true })
    ).toMatchObject({
      result: 'läuft',
      tone: 'running',
    })
    expect(workParts(t, { verb: 'read', status: 'empty', target: 'a.pdf' })).toMatchObject({
      result: 'nichts gefunden',
      tone: 'empty',
    })
    expect(workParts(t, { verb: 'law', status: 'error', query: 'x' })).toMatchObject({
      result: 'fehlgeschlagen',
      tone: 'error',
    })
  })

  test('a call stored as running whose turn ended is interrupted, never a result', () => {
    expect(workParts(t, { verb: 'search', status: 'running', query: 'x' })).toMatchObject({
      result: 'abgebrochen',
      tone: 'interrupted',
    })
  })

  test('a folded row names how many, and sums what they found', () => {
    expect(
      text(
        { verb: 'read', status: 'ok', target: 'Plan 1.pdf' },
        { fold: { count: 7, counts: { hits: 18 } } }
      )
    ).toBe(`Liest 7${NB}Dokumente: 18${NB}Stellen`)
  })

  test('folded searches carry no verb: the count says what they were', () => {
    const fold = { count: 4, counts: { hits: 9 } }
    expect(
      workParts(t, { verb: 'search', status: 'ok', mode: 'exact', query: 'x' }, { fold })
    ).toMatchObject({ verb: '', object: `4${NB}Suchen` })
    expect(workParts(t, { verb: 'law', status: 'ok', query: 'x' }, { fold })).toMatchObject({
      verb: '',
      object: `4${NB}Suchen im RIS`,
    })
    expect(workParts(t, { verb: 'model', status: 'ok', query: 'x' }, { fold })).toMatchObject({
      verb: '',
      object: `4${NB}Abfragen am Gebäudemodell`,
    })
    expect(workParts(t, { verb: 'list', status: 'ok', target: 'a' }, { fold })).toMatchObject({
      verb: 'Öffnet',
      object: `4${NB}Ordner`,
    })
  })

  test('a query never nests its quotes', () => {
    expect(quoteQuery(t, '„Brandabschnitt“')).toBe('Brandabschnitt')
    expect(quoteQuery(t, '"Brandabschnitt"')).toBe('Brandabschnitt')
    expect(quoteQuery(t, '„Brandabschnitt“ Tiefgarage')).toBe('‚Brandabschnitt‘ Tiefgarage')
    expect(quoteQuery(t, 'Fluchtweg "max 40 m" GK4')).toBe('Fluchtweg ‚max 40 m‘ GK4')
    expect(quoteQuery(t, '"a" und "b"')).toBe('‚a‘ und ‚b‘')
    expect(workParts(t, { verb: 'search', status: 'ok', query: '„Brandabschnitt“ Tiefgarage' }).detail).toBe(
      '„‚Brandabschnitt‘ Tiefgarage“'
    )
    expect(quoteQuery(translatorFor(chatCopy, 'en'), '"a" b')).toBe('‘a’ b')
  })

  test('a look’s region reads in the reader’s language; an unknown phrase stands', () => {
    expect(regionWords(translatorFor(chatCopy, 'en'), 'oben rechts')).toBe('top right')
    expect(regionWords(translatorFor(chatCopy, 'en'), 'in der Seitenmitte')).toBe('page center')
    expect(regionWords(t, 'oben rechts')).toBe('oben rechts')
    expect(regionWords(t, '25 %')).toBe('25 %')
  })

  test('the settled head of a one-call turn is in the past, for every verb', () => {
    expect(settledHead(t, { verb: 'read', status: 'ok', target: 'b.pdf' }, 'Brandschutzkonzept')).toBe(
      'Gelesen: Brandschutzkonzept'
    )
    expect(settledHead(t, { verb: 'search', status: 'ok', query: 'x', shelf: 'project' })).toBe(
      'In den Dokumenten gesucht'
    )
    expect(settledHead(t, { verb: 'read', status: 'ok' })).toBe('Ein Dokument gelesen')
    const tEn = translatorFor(chatCopy, 'en')
    expect(settledHead(tEn, { verb: 'law', status: 'ok', query: 'x' })).toBe('Searched the RIS')
    for (const verb of ['search', 'list', 'read', 'look', 'lookup', 'law', 'web', 'model', 'workspace'] as const) {
      expect(chatCopy.messages.de.thinking.work.done[verb]).toMatch(/\{name\}/)
      expect(chatCopy.messages.en.thinking.work.done[verb]).toMatch(/\{name\}/)
    }
  })

  test('the English twin reads', () => {
    const tEn = translatorFor(chatCopy, 'en')
    expect(
      workPartsText(
        workParts(tEn, {
          verb: 'search',
          status: 'ok',
          mode: 'exact',
          shelf: 'project',
          query: 'x',
          counts: { hits: 2, documents: 1 },
        })
      )
    ).toBe(`Searches verbatim in the project: 2${NB}hits in 1${NB}document – “x”`)
  })
})

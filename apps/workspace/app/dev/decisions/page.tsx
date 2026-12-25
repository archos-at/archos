'use client'

import type { JSX } from 'react'
import { ProjectSectionFrame } from '@/components/shell/project-section-frame'
import { decisionFixture, linkTo, waitingFixture } from '@/features/decisions/lib/decision-fixture'
import { DecisionsPanel } from '@/features/decisions/components/decisions-panel'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'

const folder = (name: string, holds: number, unconfirmed: number, open: number) => ({ name, holds, unconfirmed, open, replaced: 0, outdated: 0 })
const MAY_ALL = { correct: true, sort: true, replace: true, attach: true }

const attika = decisionFixture(3, 'Attika 1,10 m über Dachbelag.', { folder: 'Dach', may: MAY_ALL, reason: 'Absturzsicherung ohne Geländer.' })
const lower = waitingFixture(4, 'Attika 1,00 m über Dachbelag.', {
  folder: 'Dach',
  appliesTo: 'Haus B',
  alongside: [{ decisionId: attika.id, number: attika.number, statement: attika.statement, folder: 'Dach', appliesTo: null }],
})
const larch = decisionFixture(6, 'Fassade in Lärche, unbehandelt.', { folder: 'Fassade', decidedByUserId: null, decidedByName: 'Bauherrschaft', withoutProof: true, may: MAY_ALL })

const DECISIONS = [
  decisionFixture(1, 'Baubeginn im Mai 2027.', { may: MAY_ALL }),
  decisionFixture(2, 'Flachdach extensiv begrünt, 10 cm Substrat.', { folder: 'Dach', may: MAY_ALL }),
  attika,
  lower,
  decisionFixture(5, 'Belag der Dachterrasse: Lärche oder Betonplatten?', { folder: 'Dach', standing: 'open', decidedByUserId: null, decidedByName: null, decidedOn: null, may: { decide: true } }),
  larch,
  waitingFixture(7, 'Fassade in Putz, gebrochen weiß.', { folder: 'Fassade', replaces: [linkTo(larch)], waitsForMe: false, askedName: 'Lena Gruber', may: { answer: false, remind: true } }),
]

export default function DecisionsPreview(): JSX.Element {
  return (
    <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv({}) }}>
      <div className="bg-background h-dvh">
        <ProjectSectionFrame projectId="dev-project" projectName="Wohnhaus Lend" pathname="/app/projects/dev-project/files/decisions" decisions>
          <DecisionsPanel projectId="dev-project" collectionName={undefined} initial={{ decisions: DECISIONS, nextCursor: null, folders: [folder('Dach', 2, 1, 1), folder('Fassade', 1, 1, 0)], mayRecord: true, leads: true }} />
        </ProjectSectionFrame>
      </div>
    </AppConfigProvider>
  )
}

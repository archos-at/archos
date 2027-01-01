import { describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { I18nProvider } from '@/i18n'
import { NewerOnServerProvider } from '../newer-on-server'
import { DeleteDocumentDialog } from './delete-document-dialog'
import type { DocumentScope } from './document-scope'

const actions = (erases: boolean) => ({ name: 'Leitfaden.pdf', isDeleting: false, erases, remove: async () => true })

function renderDialog(scope: DocumentScope, erases: boolean, linked = false) {
  render(
    <I18nProvider initialLocale="de">
      <NewerOnServerProvider newer={new Map()} linked={linked}>
        <DeleteDocumentDialog open onOpenChange={() => {}} scope={scope} actions={actions(erases)} />
      </NewerOnServerProvider>
    </I18nProvider>
  )
}

describe('DeleteDocumentDialog', () => {
  it('tells a Meine Ablage reader that the file goes to the bin of Meine Ablage, not a project’s', () => {
    renderDialog('personal', false)
    expect(screen.getByText(/in den Papierkorb von Meine Ablage/)).toBeInTheDocument()
    expect(screen.queryByText(/Papierkorb des Projekts/)).toBeNull()
    expect(screen.queryByText(/keinen Papierkorb/)).toBeNull()
  })

  it('keeps the held-file sentence for a held file in Meine Ablage, which skips the bin', () => {
    renderDialog('personal', true)
    expect(screen.getByText(/zurückgehaltene Datei/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Endgültig löschen' })).toBeInTheDocument()
  })

  it('says that the file on the office’s server stays, only in a project linked to one', () => {
    renderDialog('files', false, true)
    expect(screen.getByText(/Papierkorb.*Wurde es vom Büroserver kopiert, bleibt die Datei dort liegen\.$/)).toBeInTheDocument()
    cleanup()
    renderDialog('files', false)
    expect(screen.queryByText(/Büroserver/)).toBeNull()
  })
})

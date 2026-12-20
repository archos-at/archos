import type { ComposerSubject } from '../composer-types'

export interface SubjectOnSide {
  composerSubject: ComposerSubject | null
  composerSubjectSide: string | null | undefined
}

export const subjectOnSide = (subject: ComposerSubject | null, side: string | null | undefined): SubjectOnSide => ({
  composerSubject: subject,
  composerSubjectSide: side,
})

export const composerSubjectFor = (state: SubjectOnSide, side: string | null): ComposerSubject | null =>
  state.composerSubjectSide === undefined || state.composerSubjectSide === side ? state.composerSubject : null

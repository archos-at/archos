import type { InputAreaController } from './use-input-area-controller'

export const composerHoldsMaterial = (controller: InputAreaController): boolean =>
  controller.sessionFiles.length > 0 ||
  controller.isUploading ||
  controller.isDictating ||
  Boolean(controller.composerSubject) ||
  Boolean(controller.composerExcerpt) ||
  Boolean(controller.slash.invokedSkill) ||
  controller.heldForUpload.held !== null

export const composerSaysSomething = (controller: InputAreaController): boolean =>
  controller.waitingNotes.length > 0 ||
  controller.isResponseMode ||
  controller.approvalPanel !== null ||
  controller.threadAwaitsHuman ||
  controller.otherProjects.length > 0 ||
  Boolean(controller.screeningHold) ||
  Boolean(controller.uploadError) ||
  Boolean(controller.composerNote) ||
  Boolean(controller.composerHint)

import { useRef } from 'react'
import { AlertTriangle } from 'lucide-react'

import { PresentRows } from '@/components/motion/presence-list'
import { Arrival } from '@/components/motion/height-arrival'
import { motion } from '@/components/motion'
import { LoadError } from '@/components/ui/load-error'
import { Alert, AlertDescription } from '@/components/ui/alert'

import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { SectionLabel } from '@/components/ui/section-label'
import { cn } from '@/lib/utils'

import { ProjectBasisStep } from './project-basis-step'

import { isQuestionSatisfied, validationMessage } from './project-intake-helpers'
import { ModuleRail, ModulePicker, QuickStartToggle } from './project-intake-modules'
import { IntakeBar, IntakeFrame, IntakeSkeleton, useFirstUnanswered, useStepBeginning } from './project-intake-frame'
import { BuildingStage } from './project-intake-buildings'
import { ReviewStep, ConflictFindings } from './project-intake-review'
import { QuestionField } from './project-intake-fields'

import type { ProjectIntakeWizardController } from './use-project-intake-wizard-controller'

export function ProjectIntakeWizardView({ controller }: { controller: ProjectIntakeWizardController }) {
  const { addBuilding, answers, buildings, checking, conflict, conflictCheckEnabled, currentStep, deferBind, deferredUploads, definition, directionRef, discardPendingBind, draftSaved, error, findings, flatVisibleQuestions, goToStep, handleNext, handleProceedAnyway, handleReviseAt, handleSave, hiddenByQuickStart, isBasis, isEdit, isReview, loading, pendingBinds, progress, projectId, quickStart, quickStartStage, reloadAfterConflict, removeBuilding, renameBuilding, retryLoad, salvageNotice, saved, savedBuildingIds, saving, setAnswer, setExpandedStages, setMode, setQuickStart, skipRestOfStage, stage, stageProgress, stages, stepEnter, t, totalSteps, touched } = controller
  const { beginning, heading } = useStepBeginning(loading ? null : currentStep)
  const { form, goToUnanswered } = useFirstUnanswered()
  const advanceRef = useRef<HTMLButtonElement>(null)
  if (loading) return <IntakeSkeleton afterPlaceholder isEdit={isEdit} checksBeforeSaving={conflictCheckEnabled} />

  if (error && !definition) {
    return (
      <div className="listing-container px-4 py-6 md:px-8 [&>*]:max-w-3xl">
        <LoadError title={error} onRetry={retryLoad} />
      </div>
    )
  }

  if (!definition || !stage) return null
  const held = isReview && findings !== null && findings.length > 0
  const counts = stageProgress.get(stage.id)
  return (
    <IntakeFrame
      notice={
        <Arrival>
          {salvageNotice && (
            <Alert variant="warning" className="mb-6">
              <AlertTriangle aria-hidden />
              <AlertDescription>
                {salvageNotice === 'full' ? t('intake.salvage.full') : t('intake.salvage.partial')}
              </AlertDescription>
            </Alert>
          )}
        </Arrival>
      }
      /* From `lg` a persistent rail beside the questions: vertically there is room for the real
         title and a count per module. Below it, `ModulePicker` is the same list in a sheet. */
      rail={
        <ModuleRail
          stages={stages}
          currentStep={currentStep}
          progress={stageProgress}
          onSelect={goToStep}
          t={t}
        />
      }
    >
      <div ref={beginning} className="scroll-mt-6">
        {/* Below `lg` the module list is one bar that opens a sheet: it says where you are
            (module, n/9) and is the way to any other. */}
        <ModulePicker
          stages={stages}
          currentStep={currentStep}
          progress={stageProgress}
          onSelect={goToStep}
          t={t}
        />
        <div className="mb-4 flex items-center justify-between gap-4 lg:mb-6">
          <div className="flex min-w-0 flex-1 items-center gap-4 phone:flex-col phone:items-stretch phone:gap-1.5">
            <Progress value={progress} aria-hidden="true" className="h-1 flex-1 phone:flex-none" />
            <span
              className={cn(
                'shrink-0 text-xs transition-opacity duration-quick ease-out motion-reduce:transition-none',
                draftSaved ? 'text-success opacity-100' : 'text-muted-foreground opacity-0'
              )}
              aria-live="polite"
            >
              {t('intake.draftSaved')}
            </span>
          </div>
          <QuickStartToggle
            enabled={quickStart}
            onToggle={() => {
              setQuickStart((previous) => !previous)
              setExpandedStages(new Set())
            }}
            t={t}
          />
        </div>
      </div>

      <form
        ref={form}
        noValidate
        className="flex flex-1 flex-col"
        onSubmit={(event) => {
          event.preventDefault()
          if (saving || checking || saved) return
          if (isReview) {
            if (held || controller.reviewSettling()) return
            void handleSave()
          } else {
            controller.markAdvance()
            if (!handleNext()) goToUnanswered()
          }
        }}
      >
        {/* The old step leaves in the frame the new one arrives in, from the side it lies on
            (12px, the reading direction of the rail). Nothing lingers and nothing waits: two
            steps in one place read as one garbled form, and a blank one holds the reader up. */}
        <motion.div
          key={currentStep}
          className="flex-1"
          custom={directionRef.current}
          variants={{
            enter: (direction: number) => ({ opacity: 0, x: direction * 12 }),
            center: { opacity: 1, x: 0, transition: stepEnter },
          }}
          initial={directionRef.current === 0 ? false : 'enter'}
          animate="center"
        >
          <div className="mb-6">
            <div className="flex min-h-8 items-center justify-between gap-4 pointer-coarse:min-h-11 lg:items-start">
              <div className="min-w-0">
                <SectionLabel className="max-lg:hidden" data-testid="intake-module-name">{t('intake.moduleName', { module: stage.id })}</SectionLabel>
                <h2 ref={heading} tabIndex={-1} className="text-lg font-medium lg:mt-1">{stage.title}</h2>
              </div>
              {/* Only on a module with questions; with nothing left to skip it rests in its place. */}
              {!isReview && !isBasis && counts !== undefined && counts.total > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="-me-2.5 shrink-0"
                  disabled={counts.answered === counts.total}
                  onClick={() => {
                    advanceRef.current?.focus({ preventScroll: true })
                    skipRestOfStage()
                  }}
                >
                  {t('intake.skipRest')}
                </Button>
              )}
            </div>
            {stage.description && (
              <p className="text-muted-foreground mt-1 max-w-prose text-sm">{stage.description}</p>
            )}
          </div>

          {isBasis ? (
            <ProjectBasisStep
              projectId={projectId}
              answers={answers}
              buildings={buildings}
              pendingBinds={{
                persistedBuildingIds: savedBuildingIds,
                pending: pendingBinds,
                onDefer: deferBind,
                onDiscard: discardPendingBind,
                track: deferredUploads.track,
              }}
            />
          ) : isReview ? (
            <div className="space-y-4">
              <ReviewStep
                definition={definition}
                answers={answers}
                buildings={buildings}
                onEditStage={(stageIndex) => goToStep(stageIndex)}
              />
              {findings && findings.length > 0 && (
                <ConflictFindings
                  definition={definition}
                  findings={findings}
                  saving={saving}
                  onRevise={handleReviseAt}
                  onProceed={handleProceedAnyway}
                />
              )}
            </div>
          ) : stage.scope === 'building' ? (
            <BuildingStage
              stage={quickStartStage}
              buildings={buildings}
              answers={answers}
              touched={touched}
              projectId={projectId}
              onSetAnswer={setAnswer}
              onSetMode={setMode}
              onAddBuilding={addBuilding}
              onRemoveBuilding={removeBuilding}
              onRenameBuilding={renameBuilding}
              validationMessageFor={(q) => validationMessage(q, t)}
            />
          ) : (
            <div className="space-y-6">
              <PresentRows>
                {flatVisibleQuestions.map((q) => (
                  <div key={q.id}>
                    <QuestionField
                      question={q}
                      answerKey={q.id}
                      answers={answers}
                      projectId={projectId}
                      error={
                        touched.has(q.id) && !isQuestionSatisfied(q, answers, q.id)
                          ? validationMessage(q, t)
                          : null
                      }
                      onSetAnswer={setAnswer}
                      onSetMode={setMode}
                    />
                  </div>
                ))}
              </PresentRows>
              {/* Says what Schnellstart is hiding, and offers it here. A
                  count the user cannot act on would just be a nag. */}
              <Arrival>
                {hiddenByQuickStart > 0 && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-surface border border-dashed px-4 py-3">
                    <span className="text-muted-foreground text-sm">
                      {t('intake.hiddenByQuickstart', { count: hiddenByQuickStart })}
                    </span>
                    <Button
                      type="button"
                      variant="link"
                      size="sm"
                      className="h-auto p-0 text-xs"
                      onClick={() =>
                        setExpandedStages((previous) => new Set(previous).add(stage.id))
                      }
                    >
                      {t('intake.showAllHere')}
                    </Button>
                  </div>
                )}
              </Arrival>
            </div>
          )}
        </motion.div>

        {/* Sticky to the bottom of the shell's scroll container, which the shell already sizes to
            what the on-screen keyboard leaves (`--visual-viewport-bottom`), so the bar rides above
            the keyboard: the number keypad has no Return, and Weiter is the way on. */}
        <IntakeBar
          step={currentStep}
          total={totalSteps}
          isReview={isReview}
          isEdit={isEdit}
          checksBeforeSaving={conflictCheckEnabled}
          checking={checking}
          saving={saving}
          saved={saved}
          held={held}
          advanceRef={advanceRef}
          onBack={() => goToStep(currentStep - 1)}
          notice={
            error && (
              <Alert variant="destructive" className="mb-3">
                <AlertDescription className={conflict ? 'flex flex-col items-start gap-3' : undefined}>
                  <span>{error}</span>
                  {conflict && (
                    <Button type="button" variant="secondary" size="sm" onClick={reloadAfterConflict}>
                      {t('intake.conflictReload')}
                    </Button>
                  )}
                </AlertDescription>
              </Alert>
            )
          }
        />
      </form>
    </IntakeFrame>
  )
}

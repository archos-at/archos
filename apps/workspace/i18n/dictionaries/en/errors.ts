export const errors = {
  notFound: {
    code: '404',
    title: "We couldn't find that",
    description:
      "The page or project you're looking for doesn't exist, or you no longer have access to it.",
    action: 'Back to start',
  },
  appError: {
    code: 'Error',
    title: 'Something went wrong',
    description: 'An unexpected error occurred. You can try again, or go back to the start.',
    action: 'Try again',
    backAction: 'Back to start',
    report: 'Report the error',
    reference: 'Reference: {reference}',
    reportSubject: 'Error in {productName}',
    reportAddress: 'Address: {address}',
    reportPrompt: 'What were you doing just now?',
  },
  access: {
    code: 'Access',
    title: 'You don’t have access to this',
    description:
      'This project may have been moved, or your access was changed. Check with a project admin if you think this is a mistake.',
    action: 'Go Home',
  },
  auth: {
    title: 'Authentication error',
    heading: 'Authentication Error',
    description: 'We could not sign you in. Please try again.',
    action: 'Back to home',
    tryAgain: 'Try Again',
    goHome: 'Go Home',
    redirecting: 'Redirecting…',
    loading: 'Loading',
    messages: {
      Configuration: 'There is a problem with the server configuration.',
      AccessDenied: 'You do not have permission to access this resource.',
      Verification: 'The verification link has expired or has already been used.',
      SessionExpired: 'Your sign-in expired or was completed in another tab. Please sign in again.',
      Default: 'An error occurred during authentication.',
    },
  },
  confidentialRelease:
    'This draft draws on confidential sources that not everyone who sees the chosen folder may read. Check whether it contains anything confidential from them, and confirm to file it there.',
  confinement: {
    personalShelf:
      'This conversation read from “My files”, so these steps are blocked in it: filing outside My files, tasks, memory, changes to the project profile, and annotations on documents outside My files. A file from My files enters a project only by a step of its own.',
    connector:
      'This conversation read from a connector, with your account there, so these steps are blocked in it: tasks, project and office memory, changes to the project profile, and annotations on documents. You can file a draft yourself once you checked it.',
    task: 'This conversation draws on a folder with restricted access or on another project, so it cannot create a task: tasks are visible to everyone in the project, including people who may not read that folder or project.',
    memory:
      'This conversation draws on a folder with restricted access or on another project, so nothing from it can be kept in memory: memory is read by everyone in the project or the office, including people who may not read that folder or project.',
    profilePatch:
      'This conversation draws on a folder with restricted access or on another project, so it cannot change the project context: the project context is visible to everyone in the project, including people who may not read that folder or project.',
    filing:
      'This conversation draws on a folder with restricted access or on another project, so nothing from it can be filed there: that place is visible to people who may not read the restricted folder or the other project. Filing works only into a folder restricted at least as narrowly, and never for content from other projects.',
    revision:
      'This document is in a folder with restricted access, so {productName} cannot revise it: the task for that would be visible to everyone in the project, including people not cleared for that folder. Request the changes without {productName}.',
    planDocument:
      'A document you named sits in a folder with restricted access, so it cannot be handed to a research run: a run’s documents and its report are visible to everyone in the project, including people not cleared for that folder.',
    taskBasis:
      'A file you chose sits in a folder with restricted access, so a task cannot read it: a task’s result is visible to everyone in the project, including people not cleared for that folder. Remove the file from the task.',
  },
  crossProject: {
    audienceChanged:
      'Who may read this conversation changed just now, so nothing was taken from other projects. Please ask again.',
    memory:
      'This conversation drew on other projects that are still running, or on folders of other projects with their own access list, so nothing from it is saved to project or office memory: everyone in this project reads that memory, including people who may not open those projects or folders. What came from the open folders of closed projects may be saved.',
  },
}

export const jobs = {
  title: 'Tasks',
  backToList: 'Back to list',
  loadError: 'The tasks could not be loaded.',
  tryAgain: 'Try again',

  list: {
    heading: 'Tasks',
    empty: {
      title: 'No tasks yet',
      description:
        'A task is a request with or without a rhythm. Write it once, say when it runs, and let {productName} research and file the report while you are somewhere else.',
      action: 'New task',
    },
    manualOnly: 'Manual only',
    onceOn: 'Once on {time}',
    onceDone: 'Done',
    nextRun: 'Next {time}',
    lastRun: 'Last {time}',
    neverRun: 'Never run',
    disabled: 'Paused',
    enableAria: 'Resume task “{name}”',
    disableAria: 'Pause task “{name}”',
    toggleError: 'The task could not be updated.',
    withSkill: 'Skill: {name}',
    noSkill: 'No skill',
    output: {
      chat: 'Chat',
    },
  },


  actions: {
    edit: 'Edit',
    runNow: 'Run now',
    delete: 'Delete',
  },


  schedule: {
    frequency: {
      hourly: 'Hourly',
      daily: 'Daily',
      weekly: 'Weekly',
      monthly: 'Monthly',
    },
    summaryHourly: 'Every hour at :{minute}',
    summaryDaily: 'Daily at {time}',
    summaryWeekly: 'Every {weekday} at {time}',
    summaryWeekdays: 'Monday to Friday at {time}',
    summaryMonthly: 'Monthly on day {day} at {time}',
    summaryCustom: 'On a custom schedule ({cron})',
    inTimezone: '{summary} · {timezone}',
  },

  run: {
    submitted: 'Started.',
    submittedDetail: 'It is running now — follow it under Tasks.',
    skipped: 'Skipped',
    error: 'That could not be started.',
    disabled: 'Resume the task before running it.',
  },

  deleteDialog: {
    title: 'Delete task',
    description: 'This permanently deletes “{name}” and its history. This cannot be undone.',
    confirm: 'Delete task',
    cancel: 'Cancel',
    error: 'The task could not be deleted.',
  },

  builder: {
    stepsLabel: 'Steps',
    stepProgress: 'Step {current} of {total}',
    steps: {
      task: 'Task',
      schedule: 'When',
      review: 'Review',
      taskTitle: 'What should {productName} do?',
      taskHint:
        'Write the request like a message in the chat. Say everything it needs, because {productName} does not read your other chats for it.',
      scheduleTitle: 'When should the task run?',
      scheduleHint: 'Once, regularly, or only when you start it yourself.',
      reviewTitle: 'Does this look right?',
      reviewHint: 'Nothing has been saved yet.',
    },
    next: 'Continue',
    back: 'Back',
    cancel: 'Cancel',
    create: 'Create task',
    save: 'Save task',
    saving: 'Saving…',

    nameLabel: 'Name',
    namePlaceholder: 'e.g. Weekly OIB fire-safety scan',
    nameHint: 'What the task is called in the list. If you leave it empty, the first line of the request becomes the name.',
    nameRequired: 'A name is required.',
    nameTooLong: 'The name is too long (max 200 characters).',

    promptLabel: 'The request',
    promptPlaceholder:
      'Check the current project documents for open fire-safety points and list every deviation with its OIB clause.',
    promptHint: '{productName} gets this request on every run.',
    promptRequired: 'A request is required.',
    promptTooLong: 'The request is too long (max 8000 characters).',

    advancedSources: 'Data sources',
    advancedSchedule: 'Time zone and custom schedule',

    sourcesSection: 'Data sources',
    sourcesSummary: '{count, plural, one {# extra source} other {# extra sources}}',
    knowledgeAlways:
      'Project documents, the OIB knowledge base and Austrian law (RIS) — always included in every run',
    additionalSourcesLabel: 'Additional sources',
    sourcesHint:
      'Add sources beyond the knowledge base. Leave all unchecked to allow every available source.',
    sourcesAll: 'All available sources',
    sourcesLoading: 'Loading sources…',
    sourcesError: 'Sources could not be loaded — the task will use all available sources.',

    scheduleSection: 'When',
    cadence: {
      label: 'When should this task run',
      once: 'Once',
      onceHint: 'On a date you choose. After that it is done.',
      recurring: 'Recurring',
      recurringHint: 'For example every Monday, until you pause it.',
      manual: 'Manual only',
      manualHint: 'Runs only when you press “Run now”.',
    },
    dueAtLabel: 'Date and time',
    dueAtHint: 'In your local time. The task runs exactly once.',
    presetLabel: 'How often',
    timeLabel: 'Time',
    minuteLabel: 'Minute',
    minutePast: '{minute} minutes past the hour',
    weekdayLabel: 'Days',
    weekdayHint: 'Choose one or more days.',
    monthDayLabel: 'Day of the month',
    monthDayValue: '{day}',
    upcomingLabel: 'Next times',
    upcomingNone: 'With these settings the task never starts by itself.',

    customCronLabel: 'Write a custom schedule as a cron expression',
    customCronHint: 'For rhythms the four options above cannot express.',
    cronLabel: 'Cron expression',
    cronPlaceholder: '0 6 * * 1',
    cronHint: 'Five fields: minute hour day-of-month month day-of-week.',
    cronInvalid: 'Enter a valid 5-field cron expression.',
    timezoneLabel: 'Time zone',
    timezoneHint: 'The task starts by the clock in this time zone, also after daylight saving changes.',

    enabledLabel: 'Active',
    enabledHint: 'A paused task does not start, not even by hand.',

    reviewSentence: '{cadence}, {productName} writes a report. You then find it on this task.',
    reviewSentenceOnce: 'Once, on {dueAt}, {productName} writes a report. You then find it on this task.',
    reviewSentenceManual: 'Each time you press “Run now”, {productName} writes a report. You then find it on this task.',
    reviewSentenceSkill: '{productName} works with {skill}.',

    createAndRun: 'Create and run now',
    saveAndRun: 'Save and run now',
    runNowFailed: 'The task is saved; the first run could not be started.',

    createSuccess: 'Task created.',
    updateSuccess: 'Task saved.',
    saveError: 'The task could not be saved.',

    preview: {
      title: 'Show the request',
      subtitle:
        '{productName} gets this text on every run, together with the basis and your decisions on earlier runs.',
    },
  },

  history: {
    title: 'Task history',
    loading: 'Loading tasks…',
    loadError: 'The history could not be loaded.',
    empty: 'This task has not run yet.',
    openChat: 'Open chat',
    viewProgress: 'View progress',
    scheduler: 'Scheduler',
    trigger: {
      manual: 'Manual',
      schedule: 'Scheduled',
      delegated: 'From chat',
    },
  },
}

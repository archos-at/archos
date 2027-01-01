export const jobs = {
  title: 'Automations',
  backToList: 'Back to list',
  loadError: 'The automations could not be loaded.',
  tryAgain: 'Try again',

  list: {
    heading: 'Automations',
    empty: {
      title: 'No automations yet',
      description:
        'An automation is a request with or without a rhythm. Write it once, say when it runs, and let {productName} research and file the report while you are somewhere else.',
      action: 'New automation',
    },
    manualOnly: 'Manual only',
    onceOn: 'Once on {time}',
    onceDone: 'Done',
    nextRun: 'Next {time}',
    lastRun: 'Last {time}',
    neverRun: 'Never run',
    disabled: 'Paused',
    enableAria: 'Resume automation “{name}”',
    disableAria: 'Pause automation “{name}”',
    toggleError: 'The automation could not be updated. Please try again.',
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
    days: {
      daily: 'daily {times}',
      weekdays: 'Monday to Friday {times}',
      weekly: 'every {weekday} {times}',
      monthly: 'monthly on day {day} {times}',
      monthlyMany: 'monthly on days {day} {times}',
      ofMonths: 'on day {day} of {months} {times}',
      ordinal: '{day}',
    },
    times: {
      clock: 'at {time}',
      hourly: 'every hour at :{minute}',
      hourlyBetween: 'every hour from {from} to {to}',
      hours: 'every {count} hours',
      hoursBetween: 'every {count} hours from {from} to {to}',
      minutes: '{count, plural, one {every minute} other {every # minutes}}',
      minutesBetween: '{count, plural, one {every minute} other {every # minutes}} from {from} to {to}',
    },
    only: '{sentence}, only in {only}',
    onlyMonths: '{months}',
    onlyLongMonths: 'months that have that day',
    summaryCustom: 'On a custom schedule ({cron})',
    inTimezone: '{summary} · {timezone}',
  },

  run: {
    submitted: 'Started.',
    submittedDetail: 'It is running now — follow it under Automations.',
    skipped: 'Skipped',
    error: 'That could not be started. Please try again.',
  },

  deleteDialog: {
    title: 'Delete “{name}”?',
    description: 'No new run starts. The chats so far stay in the project.',
    confirm: 'Delete',
    cancel: 'Cancel',
    error: 'The automation could not be deleted. Please try again.',
  },

  builder: {
    stepsLabel: 'Steps',
    stepProgress: 'Step {current} of {total}',
    steps: {
      task: 'Automation',
      schedule: 'When',
      review: 'Review',
      taskTitle: 'What should {productName} do?',
      taskHint:
        'Write the request like a message in the chat. Say everything it needs, because {productName} does not read your other chats for it.',
      scheduleTitle: 'When should the automation run?',
      scheduleHint: 'Once, regularly, or only when you start it yourself.',
      reviewTitle: 'Does this look right?',
      reviewHint: 'Nothing has been saved yet.',
      reviewHintEditing: 'Your changes have not been saved yet.',
    },
    next: 'Continue',
    back: 'Back',
    cancel: 'Cancel',
    create: 'Create automation',
    save: 'Save',
    saving: 'Saving…',

    nameLabel: 'Name',
    namePlaceholder: 'e.g. Weekly OIB fire-safety scan',
    nameHint: 'What the automation is called in the list. If you leave it empty, the first line of the request becomes the name.',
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
    sourcesError: 'Sources could not be loaded — the automation will use all available sources.',

    scheduleSection: 'When',
    cadence: {
      label: 'When should this automation run',
      once: 'Once',
      onceHint: 'On a date you choose. After that it is done.',
      recurring: 'Recurring',
      recurringHint: 'For example every Monday, until you pause it.',
      manual: 'Manual only',
      manualHint: 'Runs only when you press “Run now”.',
    },
    dueAtLabel: 'Date and time',
    dueAtHint: 'In your local time. The automation runs exactly once.',
    dueAtRequired: 'Choose a date and time',
    presetLabel: 'How often',
    timeLabel: 'Time',
    minuteLabel: 'Minute',
    minutePast: '{minute} minutes past the hour',
    weekdayLabel: 'Days',
    weekdayHint: 'Choose one or more days.',
    monthDayLabel: 'Day of the month',
    monthDayValue: '{day}',
    upcomingLabel: 'Next times',
    upcomingNone: 'With these settings the automation never starts by itself.',

    customCronLabel: 'Write a custom schedule as a cron expression',
    customCronHint: 'For rhythms the four options above cannot express.',
    cronLabel: 'Cron expression',
    cronPlaceholder: '0 6 * * 1',
    cronHint: 'Five fields: minute hour day-of-month month day-of-week.',
    cronInvalid: 'Enter a valid 5-field cron expression.',
    timezoneLabel: 'Time zone',
    timezoneHint: 'The automation starts by the clock in this time zone, also after daylight saving changes.',

    enabledLabel: 'Active',
    enabledHint: 'A paused automation does not start by itself. You can still run it by hand.',

    reviewSentence: '{cadence}, {productName} writes a report. You then find it on this automation.',
    reviewSentenceOnce: 'Once, on {dueAt}, {productName} writes a report. You then find it on this automation.',
    reviewSentenceManual: 'Each time you press “Run now”, {productName} writes a report. You then find it on this automation.',
    reviewSentenceSkill: '{productName} works with {skill}.',

    createAndRun: 'Create and run now',
    saveAndRun: 'Save and run now',
    runNowFailed: 'The automation is saved; the first run could not be started.',

    createSuccess: 'Automation created.',
    updateSuccess: 'Automation saved.',
    saveError: 'The automation could not be saved. Please try again.',

    preview: {
      title: 'Show the request',
      subtitle:
        '{productName} gets this text on every run, together with the basis and your decisions on earlier runs.',
    },
  },
}

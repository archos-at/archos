export const skills = {
  title: 'Skills',
  subtitle:
    'How you, your office and your projects work: the steps, what to check, what to deliver. {productName} follows a skill when the work calls for it, or when you invoke it with “/”. The rules themselves come from the knowledge of the site, never from a skill.',

  section: {
    rowActions: 'Actions for “{name}”',
    user: {
      title: 'My skills',
      description:
        'How you like a job done: the steps, what to check, what to deliver. Only you see them, and {productName} follows them in all your work.',
      empty: 'No skills of your own yet.',
    },
    organization: {
      title: 'Office skills',
      description:
        'How the office works, shared with every member. A person’s or a project’s skill of the same name wins over the office’s. The rules themselves come from the knowledge of the site, never from a skill.',
      empty: 'The office has no skills of its own yet.',
    },
    project: {
      title: 'Project skills',
      description:
        'How this project works, for everyone in it. A project skill wins over a personal or an office skill of the same name.',
      empty: 'This project has no skills of its own yet.',
      alsoInReach: 'Also in use here',
    },
  },

  toolbox: {
    ownHeading: 'Your skills',
    newSkill: 'New skill',
    loadError: 'Your skills could not be loaded.',
    empty: {
      title: 'No skills yet',
      description:
        'Write one for yourself, your office or this project. A skill is a name, a description saying when it applies, and the way of working itself.',
      action: 'New skill',
    },
    origin: {
      disabled: 'Switched off',
    },
    holder: {
      user: 'Personal',
      organization: 'Office',
      project: 'Project',
      platform: 'From {productName}',
      shadowedBy: 'Not in use: the {holder} skill of this name wins',
    },
    scope: {
      chatOnly: 'Chat agent only',
      deepOnly: 'Deep research only',
    },
    actions: {
      edit: 'Edit',
      delete: 'Delete',
      viewBody: 'View instruction',
      enabledAria: 'Use the skill “{name}” in this organization',
      openAria: 'Open the skill “{name}”',
    },
    search: {
      label: 'Search skills',
      placeholder: 'Search skills…',
      noMatches: 'No skills match “{query}”.',
      showAll: 'Show everything',
    },
    category: {
      unsortedHeading: 'Unsorted',
    },
    categories: {
      button: 'Categories',
      title: 'Arrange categories',
      description:
        'Categories group the Skills tab. Removing one never removes the skills on it — they fall back to unsorted.',
      newPlaceholder: 'New category name…',
      create: 'Add category',
      nameLabel: 'Name',
      descriptionLabel: 'Description (optional)',
      save: 'Save',
      cancel: 'Cancel',
      rename: 'Rename',
      renameAria: 'Rename category “{name}”',
      delete: 'Remove category',
      deleteAria: 'Remove category “{name}”',
      count: '{count, plural, one {# skill} other {# skills}}',
      deleteTitle: 'Remove the category “{name}”?',
      deleteDescription:
        '{count, plural, one {# skill stands on it and falls back to unsorted.} other {# skills stand on it and fall back to unsorted.}}',
      deleteConfirm: 'Remove category',
      empty: 'No categories yet — add one to start arranging.',
      createError: 'The category could not be saved.',
      deleteError: 'The category could not be removed.',
    },
  },

  drawer: {
    close: 'Close details',
    categoryLabel: 'Category',
    unsorted: 'Unsorted',
    statusLabel: 'Status',
    statusOn: 'In play',
    statusOff: 'Switched off',
    originLabel: 'Maintained by',
    switchAria: 'Use the skill “{name}” in this organization',
    instructionHeading: 'Instruction',
    detailHeading: 'About this skill',
    originOrg: 'Written in this organization',
    originPlatform: 'Curated by {productName}',
    originClone: 'Cloned from “{name}”',
    goneTitle: 'Not found',
    gone: 'This skill is not on this page. The link may be stale, or the skill was deleted.',
    loadingTitle: 'Loading',
  },

  curated: {
    heading: 'Featured skills',
    origin: 'Curated by {productName}',
    count: '{active} of {total} on',
    hint: 'Skills {productName} maintains for your organization. Switch one on and the agent may use it; switch it off and it disappears from the “/” menu and from what the agent can pick.',
    actions: {
      enabledAria: 'Use the {productName} skill “{name}” in this organization',
    },
  },

  actions: {
    delete: 'Delete',
  },

  editor: {
    discardTitle: 'Discard your changes?',
    discardBody: 'What you entered for this skill will be lost.',
    discardConfirm: 'Discard',
    discardKeep: 'Keep editing',
    steps: {
      label: 'Steps',
      progress: 'Step {current} of {total}',
      back: 'Back',
      next: 'Next',
      what: 'What it does',
      instructions: 'Instructions',
      check: 'Check',
      whatTitle: 'What can this skill do?',
      whatHint:
        'These two lines are all an agent reads before deciding whether to load the skill. Everything else is only read once it has.',
      instructionsTitle: 'What should it do?',
      instructionsHint:
        'The procedure, in the words you would use to brief a colleague. Loaded only when the agent reaches for the skill.',
      checkTitle: 'Read it back',
      checkHint:
        'A reviewer reads the skill the way an agent will. Run it, then decide what its findings are worth.',
      advanced: 'Advanced',
    },
    review: {
      heading: 'Skill check',
      subtitle:
        'A reviewer reads the skill the way an agent will and says what would stop it being picked. Run it before saving; what it finds is yours to weigh.',
      action: 'Check this skill',
      running: 'Checking…',
      clean: 'Nothing to flag. The description says what the skill does and when to use it.',
      unavailable: 'The check could not run just now. Nothing was assessed — you can still save.',
      required: 'Run the check before saving.',
      again: 'Check again',
      openCount: '{count, plural, one {# finding} other {# findings}}',
      staleAction: 'The skill has changed since this check. Run it again to see where it stands.',
      stale: 'The skill has changed since this check. Run it again.',
      fields: {
        name: 'Name',
        description: 'Description',
        body: 'Instructions',
      },
    },
    preview: {
      heading: 'SKILL.md',
      subtitle: 'Exactly what gets stored, and exactly what an agent reads.',
      level1: 'Always loaded',
      level1Hint:
        'Every skill contributes this much to the agent’s context on every turn — which is why the description has to say when the skill applies.',
      level2: 'Loaded on activation',
      level2Hint:
        'These instructions reach the agent only if it decides to use this skill, so length costs nothing until then.',
      descriptionPlaceholder: 'What this skill does, and when to use it.',
      emptyBody: 'No instructions yet.',
    },
    createTitle: 'New skill',
    editTitle: 'Edit skill',
    createSubtitle:
      'Author a reusable skill in the agentskills.io format: a name, a description and the instruction body.',
    editSubtitle: 'Adjust the skill. Jobs that already use it keep their saved snapshot.',
    nameLabel: 'Name',
    namePlaceholder: 'e.g. oib-fire-check',
    nameHint: 'Lowercase and hyphens. It is exactly what people type after “/” in chat.',
    nameRequired: 'A name is required.',
    nameTooLong: 'Skill names are at most 64 characters.',
    nameInvalid:
      'Skill names must be lowercase a-z/0-9 separated by single hyphens (no leading, trailing or consecutive hyphens).',
    descriptionLabel: 'Description',
    descriptionPlaceholder: 'The Gebäudeklasse every later OIB number hangs off.',
    descriptionHint:
      'One sentence. What the skill does, in the words your colleagues type. The agent reads only this line before deciding whether to load the rest.',
    descriptionRequired: 'A description is required.',
    descriptionTooLong: 'Descriptions are at most 1024 characters.',
    bodyLabel: 'Instruction',
    bodyPlaceholder: 'The full instruction the agent follows when this skill runs.',
    bodyHint:
      'Markdown. These instructions only reach the agent once it loads the skill, so their length costs nothing until then.',
    bodyRequired: 'The instruction body is required.',
    bodyTooLong: 'Instruction bodies are at most 32000 characters.',
    markdown: {
      h1: 'Heading 1',
      h2: 'Heading 2',
      h3: 'Heading 3',
      bold: 'Bold (ctrl + B)',
      italic: 'Italic (ctrl + I)',
      code: 'Inline code',
      codeBlock: 'Code block',
      bulletList: 'Bullet list',
      numberedList: 'Numbered list',
      taskList: 'Task list',
      link: 'Insert link',
      quote: 'Quote',
      table: 'Insert table',
      edit: 'Text only',
      split: 'Text and preview',
      preview: 'Preview only',
      fullscreen: 'Fullscreen',
    },
    agents: {
      heading: 'Availability',
      hint: 'Which agents may use this skill. Both, by default.',
      chat: {
        label: 'Chat agent',
        hint: 'Answers questions in chat. This is where you invoke the skill with “/”.',
      },
      deep: {
        label: 'Deep research agent',
        hint: 'Runs the long-form research in the background and writes the report.',
      },
    },
    raw: {
      heading: 'Advanced: edit the SKILL.md directly',
      subtitle: 'Paste or edit the whole document — the fields above are rewritten from it.',
      documentLabel: 'SKILL.md document',
      apply: 'Apply',
      reset: 'Reset',
      applied: 'Document applied.',
      ready: 'The document is valid. “Apply” writes it into the fields above.',
      unchanged: 'Unchanged — identical to the fields above.',
      ignored: '{productName} cannot store these fields and drops them on apply: {keys}.',
      errors: {
        'missing-frontmatter':
          'The document does not start with a “---” block. A SKILL.md always opens with YAML frontmatter.',
        'unterminated-frontmatter': 'The frontmatter block is never closed with “---”.',
        'malformed-frontmatter':
          'The frontmatter has a line that is not “key: value”. Apart from “metadata”, nested structures are not supported here.',
        'missing-name': 'The frontmatter has no “name”.',
        'missing-description': 'The frontmatter has no “description”.',
      },
    },
    cards: {
      heading: 'Preferred output cards',
      hint: 'The agent will prefer these when the content suits — a preference, not a rule.',
      searchPlaceholder: 'Search cards, e.g. comparison or escape route',
      empty: 'No preference — the agent picks the card that fits the answer.',
      noMatches: 'No card matches that search.',
      removeAria: 'Remove card type “{type}” from the preference',
    },
    category: {
      heading: 'Category',
      hint: 'Where the toolbox groups it. Unsorted is a real answer.',
      label: 'Category',
      unsorted: 'Unsorted',
    },
    hiddenLabel: 'Keep off the live line',
    hiddenHint:
      'After it runs, stay off the running one-liner. Still named under the answer.',
    enabledLabel: 'Enabled',
    enabledHint:
      'Off: the skill disappears from the “/” menu and from what the agent can pick. Jobs that already use it keep running from their saved snapshot.',
    save: 'Save skill',
    saving: 'Saving…',
    cancel: 'Cancel',
    createSuccess: 'Skill created.',
    updateSuccess: 'Skill saved.',
    saveError: 'The skill could not be saved.',
    deleteTitle: 'Delete skill',
    deleteDescription:
      'This removes “{name}” from the library. Jobs that already use it keep their saved snapshot, so they keep running unchanged.',
    deleteConfirm: 'Delete skill',
  },

  composer: {
    picker: {
      resultsAria: 'Available skills',
      empty: 'No skills available yet',
      emptyHint: 'Skills your organization adds appear here. Manage them under Skills.',
      noResults: 'No skill matches “{query}”',
      noResultsHint: 'Skills are matched on their name and on what they say they are for.',
      loading: 'Loading skills',
      builtin: 'Built-in',
      keyboardHint: '↑↓ to choose · ↵ to insert · esc to dismiss',
    },
    invoked: {
      label: 'Skill',
      hint: '{productName} sees this name and decides whether to load the skill.',
      remove: 'Remove the {name} skill from this message',
    },
    activated: {
      one: '1 skill used',
      other: '{count} skills used',
      title: 'Skills used for this answer',
      descriptionMore: 'Show more',
      descriptionLess: 'Show less',
      explainer:
        'The assistant sees every skill’s name and description at the start of a turn, and loads the full instructions only for the ones it activates. These were activated.',
    },
  },
}

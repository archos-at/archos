export const notifications = {
  title: 'Notifications',
  description:
    '{productName} tells you on this device as soon as something lands in your inbox, even when {productName} is not open.',
  push: {
    genericTitle: 'New message in {productName}',
  },
  device: {
    label: 'Notify me on this device',
    hint: 'Your browser asks for permission once. Turn it off here at any time; signing out turns it off on this device too.',
    turnOn: 'Turn on',
    turnOff: 'Turn off',
    working: 'One moment…',
    on: 'On for this device',
    failed: 'Notifications could not be turned on. Please try again.',
    removeFailed: 'The device could not be removed. Please try again.',
  },
  states: {
    unsupported: {
      title: 'This browser cannot show notifications',
      body: 'Use a current version of Chrome, Edge, Firefox or Safari to be notified here.',
    },
    denied: {
      title: 'Notifications are blocked for {productName}',
      body: 'Allow them in your browser: open the site settings next to the address (the lock icon), set Notifications to Allow and reload this page.',
    },
    needsInstall: {
      title: 'Add {productName} to your Home Screen first',
      body: 'On iPhone and iPad, notifications only work for an installed app. In Safari tap Share, choose Add to Home Screen, open {productName} from there and turn them on here.',
    },
  },
  devices: {
    title: 'Your devices',
    loadFailed: 'Your devices could not be loaded.',
    empty: 'No device receives notifications yet.',
    thisDevice: 'This device',
    lastDelivered: 'Last notified {time}',
    neverDelivered: 'Nothing delivered yet',
    remove: 'Remove',
    removeLabel: 'Remove {device}',
  },
  rules: {
    open: 'What lands here?',
    title: 'What lands in your inbox',
    description: 'What someone needs you for always arrives. The rest is up to you. What you turn off is not lost: it is under “Done”.',
    off: 'Off',
    inbox: 'Inbox',
    push: 'With notification',
    always: 'Always arrives',
    noDevice: 'Notifications are still off on this device.',
    loadFailed: 'Your settings could not be loaded.',
  },
  places: {
    title: 'An item is always in exactly one place',
    todo: {
      label: 'To do',
      hint: 'Someone needs you. Leaves by itself once it is settled.',
    },
    news: {
      label: 'Updates',
      hint: 'Good to know, nobody is waiting.',
    },
    later: {
      label: 'Later',
      hint: 'Put off by you. Comes back at the time you picked, or sooner when something happens.',
    },
    done: {
      label: 'Done',
      hint: 'Finished by you or settled by itself. You can bring back what you finished; if something new happens, it returns.',
    },
  },
  categories: {
    requests: {
      label: 'Requests to you',
      hint: 'Someone asks you or assigns you an annotation, {productName} has a question, something waits for your decision.',
    },
    results: {
      label: 'Results',
      hint: 'Finished background work, what went wrong with it, and answers to your questions and annotations.',
    },
    access: {
      label: 'Access and assignments',
      hint: 'A chat is shared with you, you join a project, a file is assigned to you.',
    },
    activity: {
      label: 'Activity',
      hint: 'New messages in chats, finished uploads, new revisions and annotations in documents you follow.',
    },
    office: {
      label: 'Office notices',
      hint: 'Storage running low, feedback from the office, changed fire ratings.',
    },
  },
  preview: {
    label: 'Show content on the lock screen',
    hint: 'Off, a notification only says that something arrived, without names or subjects.',
  },
  preferencesFailed: 'Your choice could not be saved. Please try again.',
  prompt: {
    title: 'Get notified when something arrives?',
    body: '{productName} tells you on this device when someone needs you.',
    turnOn: 'Turn on',
    dismiss: 'Not now',
    blocked: 'Notifications are blocked – here is how to turn them on',
  },
  offer: {
    mentioned: '{actor} mentioned you. Do you want to be notified on this device?',
    actor: '{actor} needs you in {productName}. Do you want to be notified on this device?',
    someone: 'Someone needs you in {productName}. Do you want to be notified on this device?',
    piloti: '{productName} has a question for you. Do you want to be notified on this device?',
    turnOn: 'Turn on',
    notNow: 'Not now',
  },
}

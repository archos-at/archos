const de = {
  meta: {
    title: 'Kontakt',
    description: 'Kontakt zu {name}: E-Mail, Adresse und Nachrichtenformular.',
  },
  hero: {
    title: 'Kontakt.',
    text: 'Schreiben Sie uns.\nWir antworten in der Regel innerhalb eines Werktags.',
  },
  info: {
    email: 'E-Mail',
    address: 'Adresse',
    addressValue: '{street}, {postalCode} {city}, Österreich',
    linkedin: 'LinkedIn',
    linkedinValue: '{name} auf LinkedIn',
  },
  demo: {
    title: 'Möchten Sie {name} sehen?',
    text: 'Fragen Sie direkt eine Demo an. Wir zeigen Ihnen {name} an einem echten Projekt, unverbindlich.',
    security: 'Fragen zu Datenschutz und IT beantworten wir unter',
  },
  form: {
    name: 'Name *',
    email: 'E-Mail *',
    emailPlaceholder: 'name@buero.at',
    office: 'Büro (optional)',
    officePlaceholder: 'Name des Planungsbüros',
    message: 'Womit können wir helfen? *',
    missing: {
      name: 'Bitte geben Sie Ihren Namen an.',
      email: 'Bitte geben Sie Ihre E-Mail-Adresse an, damit wir antworten können.',
      message: 'Bitte schreiben Sie uns kurz, worum es geht.',
    },
    malformedEmail: 'Diese E-Mail-Adresse ist unvollständig. Beispiel: name@buero.at',
    sending: 'Wird gesendet …',
    noteBefore:
      'Pflichtfelder sind mit * markiert. Wir verwenden Ihre Angaben nur, um Ihre Anfrage zu beantworten. Mehr dazu in der',
    noteLink: 'Datenschutzerklärung',
    noteAfter: '.',
    submit: 'Nachricht senden',
    subject: 'Kontaktanfrage über die Website: {office}',
    delivered: {
      title: 'Danke, Ihre Nachricht ist bei uns angekommen.',
      text: 'Wir antworten Ihnen in der Regel innerhalb eines Werktags an die angegebene E-Mail-Adresse.',
    },
    sent: {
      title: 'Ihre Nachricht liegt in Ihrem E-Mail-Programm bereit.',
      text: 'Wir haben Ihre Angaben in eine E-Mail an uns übernommen. Senden Sie sie dort ab, dann antworten wir Ihnen.',
      fallback: 'Hat sich kein E-Mail-Programm geöffnet? Schreiben Sie uns direkt an',
      edit: 'Angaben bearbeiten',
    },
  },
};

const en: typeof de = {
  meta: {
    title: 'Contact',
    description: 'Contact {name}: email, address and message form.',
  },
  hero: {
    title: 'Contact.',
    text: 'Write to us.\nWe usually reply within one working day.',
  },
  info: {
    email: 'Email',
    address: 'Address',
    addressValue: '{street}, {postalCode} {city}, Austria',
    linkedin: 'LinkedIn',
    linkedinValue: '{name} on LinkedIn',
  },
  demo: {
    title: 'Would you like to see {name}?',
    text: 'Request a demo directly. We will show you {name} on a real project, with no obligation.',
    security: 'Questions about data protection and IT are answered under',
  },
  form: {
    name: 'Name *',
    email: 'Email *',
    emailPlaceholder: 'name@office.com',
    office: 'Office (optional)',
    officePlaceholder: 'Name of the planning firm',
    message: 'How can we help? *',
    missing: {
      name: 'Please enter your name.',
      email: 'Please enter your email address so that we can reply.',
      message: 'Please tell us briefly what it is about.',
    },
    malformedEmail: 'This email address is incomplete. Example: name@office.com',
    sending: 'Sending …',
    noteBefore:
      'Required fields are marked with *. We use your details only to answer your enquiry. More on this in the',
    noteLink: 'privacy policy',
    noteAfter: '.',
    submit: 'Send message',
    subject: 'Enquiry via the website: {office}',
    delivered: {
      title: 'Thank you, your message has reached us.',
      text: 'We usually reply within one working day, to the email address you gave.',
    },
    sent: {
      title: 'Your message is ready in your email program.',
      text: 'We have put your details into an email to us. Send it from there, and we will reply.',
      fallback: 'No email program opened? Write to us directly at',
      edit: 'Edit details',
    },
  },
};

export default { de, en };

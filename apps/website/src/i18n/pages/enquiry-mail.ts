// The confirmation repeats nothing the visitor typed: anyone can enter any address in the form,
// so it must be useless as a carrier for someone else's text.
const de = {
  notification: {
    from: '{name} Website',
    title: { contact: 'Neue Nachricht über die Website.', demo: 'Neue Demo-Anfrage.' },
    reply: 'Antworten',
    replyHint: 'Antworten geht direkt an die anfragende Person.',
  },
  confirmation: {
    contact: {
      subject: 'Ihre Nachricht an {name}',
      title: 'Danke für Ihre Nachricht.',
      body: [
        'Ihre Nachricht ist bei uns angekommen. Wir antworten Ihnen in der Regel innerhalb eines Werktags.',
        'Falls Sie uns nicht geschrieben haben, können Sie diese E-Mail ignorieren.',
        'Ihr {name}-Team',
      ],
    },
    demo: {
      subject: 'Ihre Demo-Anfrage an {name}',
      title: 'Danke für Ihre Demo-Anfrage.',
      body: [
        'Wir melden uns in der Regel innerhalb eines Werktags bei Ihnen, um einen Termin zu vereinbaren.',
        'Möchten Sie in der Demo etwas Bestimmtes sehen, oder soll noch jemand aus Ihrem Büro dabei sein? Antworten Sie einfach auf diese E-Mail.',
        'Falls Sie diese Anfrage nicht gestellt haben, können Sie diese E-Mail ignorieren.',
        'Ihr {name}-Team',
      ],
    },
  },
};

const en: typeof de = {
  notification: {
    from: '{name} website',
    title: { contact: 'New message through the website.', demo: 'New demo request.' },
    reply: 'Reply',
    replyHint: 'Replying goes straight to the person who asked.',
  },
  confirmation: {
    contact: {
      subject: 'Your message to {name}',
      title: 'Thank you for your message.',
      body: [
        'Your message has reached us. We usually reply within one working day.',
        'If you did not write to us, you can ignore this email.',
        'The {name} team',
      ],
    },
    demo: {
      subject: 'Your {name} demo request',
      title: 'Thank you for your demo request.',
      body: [
        'We usually get back to you within one working day to arrange a date.',
        'Is there something in particular you would like to see, or should someone else from your office join? Just reply to this email.',
        'If you did not send this request, you can ignore this email.',
        'The {name} team',
      ],
    },
  },
};

export default { de, en };

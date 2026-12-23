const de = {
  title: 'Datensicherheit: KI und DSGVO im Architekturbüro',
  description:
    'Wie {name} die Daten Ihres Büros schützt: Hosting in Wien, Auftragsverarbeitung nach DSGVO, Zero Data Retention bei den Sprachmodellen, kein Training mit Ihren Daten.',
  hero: {
    title: 'Ihre Daten bleiben Ihre.',
    text: 'Pläne, Verträge und Bürowissen sind vertraulich. {name} ist so gebaut, dass Ihr Büro jederzeit die Kontrolle behält.',
    drawing: 'Das Wissen eines Büros als geschlossene Insel aus Höhenlinien. Die Linien von außen ziehen daran vorbei.',
  },
  intro: {
    title: 'So schützen wir Ihre Daten.',
  },
  items: [
    {
      title: 'Volle Kontrolle über Ihre Daten',
      text: 'Ihr Büro entscheidet, welche Daten in {name} kommen, wie lange sie gespeichert bleiben, und kann sie jederzeit löschen.',
    },
    {
      title: 'Kein Training mit Ihren Daten',
      text: 'Ihre Daten bleiben Ihre. Weder Fragen noch Antworten oder hochgeladene Unterlagen werden genutzt, um KI-Modelle zu trainieren.',
    },
    {
      title: 'Zero Data Retention',
      text: 'Für alle KI-Anfragen gilt Zero Data Retention: Die Anbieter der Sprachmodelle speichern weder Ihre Fragen noch die Antworten.',
    },
    {
      title: 'Hosting in Wien',
      text: 'Workspace und Projektdaten liegen in einem Rechenzentrum von IPAX in Wien. Österreichischer Betreiber, europäisches Recht.',
    },
    {
      title: 'Sie bestimmen, was {name} sieht',
      text: 'Über eine Ausschlussliste legt Ihr Büro selbst fest, welche Projekte, Ordner oder Dateien nicht auf die Plattform gelangen.',
    },
    {
      title: 'Zugriff nach Rollen',
      text: 'Mit Rollen und Rechten geben Sie Projekte und Inhalte gezielt frei: für einzelne Personen, Teams oder das ganze Büro.',
    },
  ],
  faqTitle: 'Häufige Fragen.',
  faq: [
    {
      q: 'Was bedeutet Zero Data Retention genau?',
      a: 'Wenn Sie eine Frage stellen, sucht {name} die passenden Stellen in Ihren Unterlagen heraus und schickt nur diese Ausschnitte zusammen mit der Frage an ein Sprachmodell. Der Anbieter des Modells verarbeitet die Anfrage ausschließlich, um die Antwort zu erzeugen. Danach bleibt bei ihm nichts zurück: keine Kopie der Anfrage, keine Antwort, keine Nutzung für Training. Ihre vollständigen Unterlagen verlassen dabei nie das Rechenzentrum in Wien.',
    },
    {
      q: 'Werden Daten außerhalb der EU verarbeitet?',
      a: 'Workspace und Projektdaten liegen in Wien. Die Anmeldung und die Anfragen an die Sprachmodelle können auch außerhalb der EU verarbeitet werden. Anfragen an Sprachmodelle laufen mit Zero Data Retention, und kein Modell wird mit Ihren Daten trainiert. Welche Dienstleister beteiligt sind, regelt der Auftragsverarbeitungsvertrag mit Ihrem Büro.',
    },
    {
      q: 'Was gilt, wenn wir Claude oder ChatGPT mit {name} verbinden?',
      a: 'Dann liest Ihr eigener Assistent in {name} mit, mit den Rechten der Person, die ihn verbunden hat. Was er für eine Frage abruft, geht an seinen Anbieter und wird dort nach Ihrem Vertrag mit ihm verarbeitet. Unsere Zusage zu Zero Data Retention gilt für die Anfragen, die {name} selbst stellt. Verbunden wird nichts, solange niemand es einrichtet.',
    },
    {
      q: 'Können andere Büros unsere Unterlagen sehen?',
      a: 'Nein. Jedes Büro hat einen eigenen, abgetrennten Bereich. {name} sucht nur in Ihren Unterlagen.',
    },
    {
      q: 'Wie melden sich unsere Mitarbeitenden an?',
      a: 'Über das Microsoft- oder Google-Konto Ihres Büros oder per Anmeldelink an die geschäftliche E-Mail-Adresse.',
    },
    {
      q: 'Gibt es einen Auftragsverarbeitungsvertrag?',
      a: 'Ja. Mit jedem Büro schließen wir einen Auftragsverarbeitungsvertrag nach Art. 28 DSGVO ab. Darin ist geregelt, wie wir Ihre Daten verarbeiten und welche Dienstleister beteiligt sind.',
    },
    {
      q: 'Was passiert mit unseren Daten, wenn wir {name} nicht mehr nutzen?',
      a: 'Vorher können Sie Dokumente und Antworten exportieren. Nach Vertragsende löschen wir Ihre Daten.',
    },
  ],
  cta: {
    title: 'Noch Fragen zur Datensicherheit?',
    text: 'Wir gehen sie gern mit Ihnen durch, auch mit Ihrer IT.',
  },
};

const en: typeof de = {
  title: 'Data security: AI and GDPR in architecture firms',
  description:
    'How {name} protects your office’s data: hosting in Vienna, data processing under the GDPR, Zero Data Retention with the language models, no training on your data.',
  hero: {
    title: 'Your data stays yours.',
    text: 'Plans, contracts and office knowledge are confidential. {name} is built so that your office keeps control at all times.',
    drawing: 'The knowledge of an office as a closed island of contour lines. The lines from outside pass around it.',
  },
  intro: {
    title: 'How we protect your data.',
  },
  items: [
    {
      title: 'Full control over your data',
      text: 'Your office decides which data enters {name}, how long it is kept, and can delete it at any time.',
    },
    {
      title: 'No training on your data',
      text: 'Your data stays yours. Neither questions, answers nor uploaded documents are used to train AI models.',
    },
    {
      title: 'Zero Data Retention',
      text: 'Zero Data Retention applies to all AI requests: the providers of the language models store neither your questions nor the answers.',
    },
    {
      title: 'Hosting in Vienna',
      text: 'The workspace and your project data are hosted in a data centre of IPAX in Vienna. Austrian operator, European law.',
    },
    {
      title: 'You decide what {name} sees',
      text: 'With an exclusion list, your office decides which projects, folders or files never reach the platform.',
    },
    {
      title: 'Access by role',
      text: 'With roles and permissions, you share projects and content selectively: with individual people, teams or the whole office.',
    },
  ],
  faqTitle: 'Frequently asked questions.',
  faq: [
    {
      q: 'What exactly does Zero Data Retention mean?',
      a: 'When you ask a question, {name} finds the relevant passages in your documents and sends only these excerpts to a language model, together with the question. The provider of the model processes the request solely to generate the answer. Afterwards nothing remains with it: no copy of the request, no answer, no use for training. Your complete documents never leave the data centre in Vienna.',
    },
    {
      q: 'Is any data processed outside the EU?',
      a: 'The workspace and your project data are hosted in Vienna. Sign-in and the requests to the language models may also be processed outside the EU. Requests to language models run with Zero Data Retention, and no model is trained on your data. The data processing agreement with your office names the service providers involved.',
    },
    {
      q: 'What applies when we connect Claude or ChatGPT to {name}?',
      a: 'Your own assistant then reads in {name}, with the permissions of the person who connected it. What it fetches for a question goes to its provider and is processed there under your contract with them. Our commitment to Zero Data Retention covers the requests that {name} makes itself. Nothing is connected until someone sets it up.',
    },
    {
      q: 'Can other offices see our documents?',
      a: 'No. Each office has its own separate area. {name} only searches your documents.',
    },
    {
      q: 'How do our staff sign in?',
      a: 'With your office’s Microsoft or Google account, or through a sign-in link sent to the business email address.',
    },
    {
      q: 'Is there a data processing agreement?',
      a: 'Yes. We conclude a data processing agreement under Art. 28 GDPR with every office. It sets out how we process your data and which service providers are involved.',
    },
    {
      q: 'What happens to our data if we stop using {name}?',
      a: 'Before you leave, you can export documents and answers. When the contract ends, we delete your data.',
    },
  ],
  cta: {
    title: 'Any questions about data security?',
    text: 'We are happy to go through them with you and your IT team.',
  },
};

export default { de, en };

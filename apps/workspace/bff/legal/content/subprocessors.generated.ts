// AUTO-GENERATED from configs/subprocessors/*.yaml — do not edit; run
// `.venv/bin/python scripts/generate/subprocessor_pages.py`. Strings may hold
// `{productName}`: read them through `withProductName`.
import type { LegalTable } from '../types'

/** The generated parts of the processor page in one language. */
export interface SubprocessorPageParts {
  processors: LegalTable
  selfHosted: LegalTable
  latent: string[]
  publicSources: string[]
  build: string[]
}

export const SUBPROCESSOR_PAGE: Record<'de' | 'en', SubprocessorPageParts> = {
  "de": {
    "processors": {
      "headers": [
        "Dienst",
        "Zweck",
        "Verarbeitete Daten",
        "Standort",
        "Übermittlungsgrundlage",
        "Erforderlich?"
      ],
      "rows": [
        [
          "IPAX (Hosting-Anbieter)",
          "Betrieb der Anwendung, Datenbanken und des Objektspeichers; nächtliche Sicherungskopien (Velero)",
          "Alle Anwendungsdaten",
          "Österreich (Wien)",
          "Keine Drittlandübermittlung (EU/EWR)",
          "Ja"
        ],
        [
          "OpenRouter, Inc.",
          "KI-Gateway für alle Sprachmodell-, Embedding-, Bildmodell- und Transkriptionsanfragen",
          "Chat-Nachrichten; Dokumentinhalte, die eine Frage braucht (Passagen, bei Bedarf ganze Seiten); beim Einlesen jede Seite eines Dokuments; aus Dateien auf dem verbundenen Server Ihres Büros, was eine Frage braucht (Namen, Fundstellen, Texte, bei Bedarf Bilder einzelner Seiten); abgerufene Vorschriften; erzeugte Antworten; Audio von Diktaten und ihr Text, den ein schnelles Modell ausformuliert, mit dem maskierten Entwurf davor; aus einem in Archicad geöffneten Modell eine Übersicht und die Angaben, die eine Frage braucht (Bauteile, Räume, Eigenschaften, Maße, bei Bedarf Bilder der Ansicht); die technische Kennung der Organisation als Name ihres Schlüssels",
          "USA (Gateway); vorgelagerter Modellanbieter variiert — siehe Hinweis unten",
          "Standardvertragsklauseln (Art. 46 DSGVO); EU-US Data Privacy Framework, soweit der Anbieter zertifiziert ist",
          "Ja"
        ],
        [
          "Vorgelagerte KI-Modellanbieter (via OpenRouter, z. B. DeepSeek, OpenAI, Anthropic, Google, Meta, Mistral)",
          "Betrieb des von Ihrer Organisation gewählten KI-Modells",
          "Gleiche Inhalte wie OpenRouter, auch die Angaben aus einem in Archicad geöffneten Modell",
          "Abhängig vom gewählten Modell (auch außerhalb EU/EWR möglich)",
          "Standardvertragsklauseln (Art. 46 DSGVO); EU-US Data Privacy Framework, soweit der Anbieter zertifiziert ist",
          "Jeweils eines, je Organisation gewählt"
        ],
        [
          "ElevenLabs (via OpenRouter; Ausweichmodell OpenAI Whisper)",
          "Spracheingabe im Chat (Diktat in Text umwandeln); von der Plattform festgelegt, nicht von Ihrer Organisation gewählt",
          "Audioaufnahme des Diktats",
          "USA",
          "Standardvertragsklauseln (Art. 46 DSGVO); EU-US Data Privacy Framework, soweit der Anbieter zertifiziert ist",
          "Nur wenn jemand diktiert"
        ],
        [
          "WorkOS, Inc.",
          "Identität & Anmeldung (Passwort oder Konto bei Google, Microsoft, Apple oder GitHub), Versand von Einladungs- und Bestätigungs-E-Mails, Autorisierung, Audit-Log-Speicherung, Verwahrung eigener KI-Schlüssel Ihrer Organisation (WorkOS Vault)",
          "Name, E-Mail, Organisationszugehörigkeit, Rollen, Anmeldeereignisse, Audit-Ereignisse (inkl. IP-Adresse, Browserkennung sowie Namen von Organisationen, Projekten und Dokumenten, soweit die betroffene Ablage für alle Projektmitglieder sichtbar ist, und des verbundenen Servers Ihres Büros und seiner zugeordneten Ordner); eigene KI-Schlüssel Ihrer Organisation, falls hinterlegt",
          "USA",
          "Standardvertragsklauseln (Art. 46 DSGVO); EU-US Data Privacy Framework, soweit der Anbieter zertifiziert ist",
          "Ja"
        ],
        [
          "PostHog, Inc.",
          "Produktanalyse, Sitzungsaufzeichnung, Fehlererfassung, Betriebsprotokolle (ab Warnstufe), Umfragen, Support",
          "Nutzer-ID (WorkOS), Organisations-ID und -Name, Rolle, Sprache, Seitenaufrufe, Bedienereignisse, Geräte- und Browserangaben, Angaben der Rechner mit Archicad (Betriebssystem, Versionen, Sprache von Archicad, Ausgang einer Installation, Dauer der Aufrufe), Fehlerberichte und Betriebsprotokolle (ohne deren Text), maskierte Sitzungsaufzeichnungen, Umfrageantworten und Support-Nachrichten (Text maskiert durch die Inhaltsprüfung Ihrer Organisation); KI-Metadaten und Antwort-Bewertungen aus Langfuse. Keine E-Mail-Adresse, kein Name",
          "EU (Frankfurt); Konzern mit Sitz in den USA",
          "Speicherung in der EU; Zugriff aus den USA auf Grundlage des EU-US Data Privacy Framework und von Standardvertragsklauseln",
          "Ja (Produktanalyse, Fehlererfassung); Sitzungsaufzeichnung nur falls vom Betreiber aktiviert, dann für jede Sitzung oder einen eingestellten Anteil; abschaltbar in den Profil-Einstellungen; was Rechner mit Archicad melden, legt die IT des Büros fest"
        ],
        [
          "Slack Technologies, LLC",
          "Interne Benachrichtigung unseres Teams über neue Rückmeldungen, Antwort-Bewertungen, Anfragen über die Website, Fehler und Betriebswarnungen",
          "Ticketnummer, Art der Rückmeldung, Grund einer negativen Bewertung, Name der Organisation, Links; Titel von Fehlermeldungen, die den Namen eines Dokuments oder Projekts enthalten können; Kennzahlen zu Betrieb und Kosten. Kein Text Ihrer Rückmeldungen oder Chats",
          "USA",
          "Standardvertragsklauseln (Art. 46 DSGVO); EU-US Data Privacy Framework, soweit der Anbieter zertifiziert ist",
          "Ja"
        ],
        [
          "Tavily",
          "Websuche für Recherchefragen",
          "Aus Ihren Fragen abgeleitete (KI-generierte) Suchanfragen und die Adressen gefundener Seiten, die gelesen werden",
          "USA",
          "Standardvertragsklauseln (Art. 46 DSGVO); EU-US Data Privacy Framework, soweit der Anbieter zertifiziert ist",
          "Ja (für Web-Recherche)"
        ],
        [
          "Cloudflare, Inc.",
          "DNS für die Domains von {productName}; Weiterleitung der www-Adresse auf die Hauptdomain; Empfang und Weiterleitung von E-Mails an Projektadressen (Email Routing), falls Ihre Organisation die Funktion freigeschaltet hat",
          "DNS-Abfragen der Domainnamen; nur bei Aufrufen der www-Adresse die IP-Adresse der Besucherin bzw. des Besuchers und die aufgerufene Adresse. E-Mails an Projektadressen: Absender, Empfänger und die ganze Nachricht auf dem Weg zu {productName}. Die Anwendung selbst wird direkt erreicht, nicht über Cloudflare",
          "USA (weltweites Netzwerk)",
          "Standardvertragsklauseln (Art. 46 DSGVO); EU-US Data Privacy Framework, soweit der Anbieter zertifiziert ist",
          "Ja"
        ],
        [
          "komoot GmbH (öffentlicher Photon-Dienst)",
          "Adresssuche beim Anlegen eines Projekts",
          "Die eingetippte Adresse, während Sie tippen; die Anfrage stellt unser Server, Ihre IP-Adresse erreicht komoot nicht",
          "Deutschland",
          "Keine Drittlandübermittlung (EU/EWR)",
          "Nur für die Adresssuche (vom Betreiber abschaltbar)"
        ],
        [
          "Push-Dienst Ihres Browsers (Google, Mozilla, Apple oder Microsoft)",
          "Zustellung von Benachrichtigungen, die Sie in Ihrem Browser erlaubt haben",
          "Eine verschlüsselte Benachrichtigung, die der Dienst nicht lesen kann, und die Adresse Ihres Browsers beim Dienst",
          "Abhängig von Ihrem Browser (meist USA)",
          "Keine Vereinbarung mit uns; Ihr Browser bestimmt den Dienst, und die Nachricht ist Ende-zu-Ende verschlüsselt",
          "Nur wenn Sie Benachrichtigungen erlauben"
        ],
        [
          "OpenAI, Inc. (direkt)",
          "Nur mit einem eigenen OpenAI-Schlüssel Ihrer Organisation (BYOK) oder einer abweichenden Konfiguration des Betreibers",
          "Gleiche Inhalte wie OpenRouter (siehe oben), einschließlich Audio von Diktaten",
          "USA",
          "Standardvertragsklauseln (Art. 46 DSGVO); EU-US Data Privacy Framework, soweit der Anbieter zertifiziert ist",
          "Optional (nur falls konfiguriert)"
        ],
        [
          "Eigener KI-Endpunkt Ihrer Organisation (Azure OpenAI oder eigenes Gateway)",
          "Nur wenn Ihre Organisation in den Modelleinstellungen einen eigenen Schlüssel mit eigener Adresse hinterlegt (BYOK)",
          "Gleiche Inhalte wie OpenRouter (siehe oben), statt an OpenRouter an die von Ihnen angegebene Adresse",
          "Von Ihrer Organisation bestimmt",
          "Keine Vereinbarung mit uns; Ihre Organisation wählt den Empfänger und schließt den Vertrag mit ihm",
          "Optional (nur falls konfiguriert)"
        ],
        [
          "Dienste, die Sie selbst verbinden (Konnektoren)",
          "Nur wenn Sie oder Ihre Organisation einen Dienst verbinden und ihn in einem Chat verwenden",
          "Was {productName} dem Dienst für Ihre Frage übergibt, zum Beispiel Suchbegriffe oder der Text eines Eintrags",
          "Vom verbundenen Dienst bestimmt",
          "Keine Vereinbarung mit uns; Sie oder Ihre Organisation wählen den Empfänger und schließen den Vertrag mit ihm",
          "Optional (nur falls verbunden)"
        ],
        [
          "Google Cloud EMEA Limited (Google Workspace)",
          "Zustellung von Kontakt- und Demoanfragen der Website an uns und der Bestätigung an die anfragende Person",
          "Name, E-Mail-Adresse, Büro, Funktion, Bürogröße, Land und Nachricht aus dem Formular",
          "Weltweit (Google-Rechenzentren)",
          "Standardvertragsklauseln (Art. 46 DSGVO); EU-US Data Privacy Framework, soweit der Anbieter zertifiziert ist",
          "Nein, nur für Anfragen über die Website"
        ],
        [
          "Attio Ltd",
          "Kundenverwaltung (CRM) für Kontakt- und Demoanfragen über die Website",
          "Name, E-Mail-Adresse und der Inhalt der Anfrage aus dem Formular",
          "Zu bestätigen (laut Attio Google Cloud)",
          "Vereinbarung mit Attio wird geprüft",
          "Nein, nur für Anfragen über die Website"
        ]
      ]
    },
    "selfHosted": {
      "headers": [
        "Komponente",
        "Zweck",
        "Gespeicherte Daten"
      ],
      "rows": [
        [
          "PostgreSQL",
          "Anwendungsdatenbank",
          "Projekte, Konversationen, Memory, Nutzungsledger, Konfiguration, Namen und Zugriffsprotokoll zum verbundenen Server Ihres Büros"
        ],
        [
          "SeaweedFS (S3-kompatibel / S3-compatible)",
          "Objektspeicher",
          "Hochgeladene und kopierte Dokumente; kurzzeitig Dateien, die vom Server Ihres Büros geöffnet werden"
        ],
        [
          "Qdrant",
          "Vektorindex",
          "Embeddings von Dokumenten und Vorschriften"
        ],
        [
          "Dragonfly (Redis-kompatibel / Redis-compatible)",
          "Cache, Rate-Limiting, Zustellung laufender Chats",
          "Kurzlebig und nur im Arbeitsspeicher: die Nachrichten laufender Chats, das Mitgliederverzeichnis (Name, E-Mail, Profilbild), Berechtigungsentscheidungen, Budgetstände"
        ],
        [
          "Langfuse",
          "Nachvollziehbarkeit der KI-Anfragen (Tracing)",
          "Fragen, Antworten und Zwischenschritte der KI einschließlich gefundener Dokumentauszüge; Bewertungen"
        ],
        [
          "Hatchet",
          "Warteschlange für Hintergrundarbeit",
          "Aufträge und ihre Zwischenstände"
        ],
        [
          "ClamAV",
          "Virenprüfung von Anhängen, die Externe senden",
          "Keine: geprüfte Dateien werden nicht gespeichert"
        ]
      ]
    },
    "latent": [
      "Serper (Google-Suche) (USA) — aus Ihren Fragen abgeleitete Suchanfragen; derzeit mit keinem Codepfad verbunden.",
      "Jina AI (Deutschland) — Dokumentauszüge zur Neusortierung von Suchtreffern; derzeit mit keinem Codepfad verbunden.",
      "Weights & Biases (USA) — Evaluierungsläufe; derzeit mit keinem Codepfad verbunden.",
      "LangSmith (LangChain) (USA) — vollständige KI-Eingaben und -Antworten, falls Tracing aktiviert wird.",
      "Anthropic (direkt, ohne OpenRouter) (USA) — Chat-Nachrichten und Dokumentauszüge, falls ein Modell direkt angebunden wird.",
      "Google Gemini (direkt, ohne OpenRouter) (USA) — Chat-Nachrichten und Dokumentauszüge, falls ein Modell direkt angebunden wird."
    ],
    "publicSources": [
      "Rechtsinformationssystem des Bundes (Bundeskanzleramt, Österreich): Suchbegriffe und Kennungen von Rechtsvorschriften, die aus Ihren Fragen abgeleitet sind",
      "Bundesamt für Eich- und Vermessungswesen (Österreich): das öffentliche Adressregister wird zweimal im Jahr als Ganzes heruntergeladen und bei uns gespeichert; eine eingegebene Adresse wird nur in unserer Datenbank gesucht und nie an das BEV gesendet",
      "Öffentliches Verzeichnis der MCP-Server: wird als Ganzes heruntergeladen, stündlich ergänzt und bei uns gespeichert; was Sie im Verzeichnis der Konnektoren suchen, wird nur in unserer Datenbank gesucht. Das Bild eines Dienstes holt unser Server einmal für alle von der öffentlichen Seite des Dienstes, ohne Angaben über Sie",
      "Majestic Million (CC BY 3.0): die öffentliche Rangliste der bekanntesten Websites wird höchstens einmal in der Woche als Ganzes heruntergeladen, um das Verzeichnis der Konnektoren zu ordnen; übermittelt wird nichts von Ihnen"
    ],
    "build": [
      "GitHub (USA) — Quellcode-Hosting, CI-Pipelines, Sicherheits-Scans.",
      "Pulumi Cloud (Pulumi Corporation, USA) — Zustand der Infrastruktur und die Zugangsschlüssel des Betriebs (Pulumi ESC), darunter der Zugang zum Cluster; keine Inhalte aus {productName}.",
      "Anthropic (USA) — KI-Assistent in der Entwicklung (Claude Code in Issues und Pull Requests); erhält Quellcode, Issue-Texte und CI-Protokolle, keine Daten aus {productName}.",
      "Paket-Registries, Helm-Charts und Basis-Images (PyPI, npm, Typst, Docker Hub, NVIDIA NGC, Debian-/Node-Mirrors) — Software-Abhängigkeiten, die zur Build- und Deploy-Zeit geladen werden.",
      "Let’s Encrypt (USA) — TLS-Zertifikate für die Domains von {productName}; erhält nur die Domainnamen.",
      "ClamAV-Signaturen (Cisco Talos) — Signaturen für die Virenprüfung werden heruntergeladen; nichts wird hochgeladen.",
      "Google Fonts — Schriften werden einmalig zur Build-Zeit geladen und selbst gehostet; Ihr Browser kontaktiert bei der Nutzung von {productName} niemals Google.",
      "Buffer (USA) — veröffentlicht die Beiträge unseres Blogs in sozialen Netzwerken, nachdem eine Person sie freigegeben hat; erhält nur diese Beiträge, keine Daten aus {productName}."
    ]
  },
  "en": {
    "processors": {
      "headers": [
        "Service",
        "Purpose",
        "Data processed",
        "Location",
        "Transfer safeguard",
        "Required?"
      ],
      "rows": [
        [
          "IPAX (hosting provider)",
          "Runs the application, databases and object storage; nightly backup copies (Velero)",
          "All application data",
          "Austria (Vienna)",
          "No third-country transfer (EU/EEA)",
          "Yes"
        ],
        [
          "OpenRouter, Inc.",
          "AI gateway for all language-model, embedding, vision-model and transcription requests",
          "Chat messages; the document content a question needs (passages, and whole pages where needed); every page of a document when it is read in; from files on your office's connected server what a question needs (names, passages, texts, and pictures of single pages where needed); retrieved regulations; generated answers; dictation audio and its transcript, which a fast model writes up with the masked draft before it; from a model open in Archicad an overview and the details a question needs (building elements, rooms, properties, dimensions, and pictures of the view where needed); the organization's technical identifier as the name of its key",
          "USA (gateway); upstream model provider varies — see notice below",
          "Standard contractual clauses (Art. 46 GDPR); EU-US Data Privacy Framework where the provider is certified",
          "Yes"
        ],
        [
          "Upstream AI model providers (via OpenRouter, e.g. DeepSeek, OpenAI, Anthropic, Google, Meta, Mistral)",
          "Operating the AI model selected by your organization",
          "Same content as OpenRouter receives, including the details from a model open in Archicad",
          "Depends on selected model (may be outside EU/EEA)",
          "Standard contractual clauses (Art. 46 GDPR); EU-US Data Privacy Framework where the provider is certified",
          "One at a time, selected per organization"
        ],
        [
          "ElevenLabs (via OpenRouter; fallback model OpenAI Whisper)",
          "Voice input in the chat (turning dictation into text); fixed by the platform, not chosen by your organization",
          "The dictation's audio recording",
          "USA",
          "Standard contractual clauses (Art. 46 GDPR); EU-US Data Privacy Framework where the provider is certified",
          "Only when someone dictates"
        ],
        [
          "WorkOS, Inc.",
          "Identity & sign-in (password, or an account at Google, Microsoft, Apple or GitHub), sending invitation and verification e-mails, authorization, audit-log storage, keeping your organization's own AI keys (WorkOS Vault)",
          "Name, email, organization membership, roles, sign-in events, audit events (incl. IP address, browser user agent and the names of organizations, projects and documents, where the folder concerned is visible to every project member, and of your office's connected server and its assigned folders); your organization's own AI keys, where stored",
          "USA",
          "Standard contractual clauses (Art. 46 GDPR); EU-US Data Privacy Framework where the provider is certified",
          "Yes"
        ],
        [
          "PostHog, Inc.",
          "Product analytics, session replay, error tracking, operational logs (warning level and above), surveys, support",
          "User ID (WorkOS), organization ID and name, role, language, page views, interaction events, device and browser details, details of computers with Archicad (operating system, versions, language of Archicad, how an installation ended, call durations), error reports and operational logs (without their text), masked session recordings, survey answers and support messages (text masked by your organization's content screening); AI metadata and answer ratings from Langfuse. No email address, no name",
          "EU (Frankfurt); group headquartered in the USA",
          "Stored in the EU; access from the USA under the EU-US Data Privacy Framework and standard contractual clauses",
          "Yes (product analytics, error tracking); session replay only if the operator enabled it, then for every session or a configured share; can be switched off in profile settings; what computers with Archicad report is set by the office's IT"
        ],
        [
          "Slack Technologies, LLC",
          "Notifying our team internally about new reports, answer ratings, enquiries through the website, errors and operational alerts",
          "Ticket number, kind of report, reason of a negative rating, organization name, links; titles of error messages, which can contain the name of a document or project; operational and cost figures. No text of your reports or chats",
          "USA",
          "Standard contractual clauses (Art. 46 GDPR); EU-US Data Privacy Framework where the provider is certified",
          "Yes"
        ],
        [
          "Tavily",
          "Web search for research questions",
          "Search queries derived from your questions (AI-generated from your prompts), and the addresses of found pages that are read",
          "USA",
          "Standard contractual clauses (Art. 46 GDPR); EU-US Data Privacy Framework where the provider is certified",
          "Yes (for web research)"
        ],
        [
          "Cloudflare, Inc.",
          "DNS for the {productName} domains; redirects the www address to the main domain; receiving and forwarding mail to project addresses (Email Routing), where your organization has switched the feature on",
          "DNS lookups of the domain names; for requests to the www address only, the visitor’s IP address and the requested address. Mail to project addresses: sender, recipients and the whole message on its way to {productName}. The application itself is reached directly, not through Cloudflare",
          "USA (global network)",
          "Standard contractual clauses (Art. 46 GDPR); EU-US Data Privacy Framework where the provider is certified",
          "Yes"
        ],
        [
          "komoot GmbH (public Photon service)",
          "Address search when creating a project",
          "The address you type, while you type it; our server makes the request, so your IP address does not reach komoot",
          "Germany",
          "No third-country transfer (EU/EEA)",
          "Only for address search (the operator can switch it off)"
        ],
        [
          "Your browser's push service (Google, Mozilla, Apple or Microsoft)",
          "Delivering notifications you allowed in your browser",
          "An encrypted notification the service cannot read, and your browser's address at the service",
          "Depends on your browser (usually USA)",
          "No agreement with us; your browser decides the service, and the message is end-to-end encrypted",
          "Only if you allow notifications"
        ],
        [
          "OpenAI, Inc. (direct)",
          "Only with your organization's own OpenAI key (BYOK) or an operator configuration that points there",
          "The same content OpenRouter receives (see above), including dictation audio",
          "USA",
          "Standard contractual clauses (Art. 46 GDPR); EU-US Data Privacy Framework where the provider is certified",
          "Optional (only if configured)"
        ],
        [
          "Your organization's own AI endpoint (Azure OpenAI or a gateway of your own)",
          "Only when your organization stores its own key with its own address in the model settings (BYOK)",
          "The same content OpenRouter receives (see above), sent to the address you name instead of OpenRouter",
          "Chosen by your organization",
          "No agreement with us; your organization chooses the recipient and holds the contract with it",
          "Optional (only if configured)"
        ],
        [
          "Services you connect yourself (connectors)",
          "Only when you or your organization connect a service and use it in a chat",
          "What {productName} hands the service for your question, such as search terms or the text of an entry",
          "Set by the connected service",
          "No agreement with us; you or your organization choose the recipient and hold the contract with it",
          "Optional (only if connected)"
        ],
        [
          "Google Cloud EMEA Limited (Google Workspace)",
          "Delivering contact and demo enquiries from the website to us, and the confirmation to the person who asked",
          "Name, email address, office, function, office size, country and message from the form",
          "Worldwide (Google data centres)",
          "Standard contractual clauses (Art. 46 GDPR); EU-US Data Privacy Framework where the provider is certified",
          "No, only for enquiries through the website"
        ],
        [
          "Attio Ltd",
          "Customer relationship management (CRM) for contact and demo enquiries through the website",
          "Name, email address and the content of the enquiry from the form",
          "To be confirmed (Google Cloud, according to Attio)",
          "Agreement with Attio under review",
          "No, only for enquiries through the website"
        ]
      ]
    },
    "selfHosted": {
      "headers": [
        "Component",
        "Purpose",
        "Data held"
      ],
      "rows": [
        [
          "PostgreSQL",
          "Application database",
          "Projects, conversations, memory, usage ledger, configuration, names and access log of your office's connected server"
        ],
        [
          "SeaweedFS (S3-kompatibel / S3-compatible)",
          "Object storage",
          "Uploaded and copied documents; for a short time, files opened from your office's server"
        ],
        [
          "Qdrant",
          "Vector index",
          "Document and regulation embeddings"
        ],
        [
          "Dragonfly (Redis-kompatibel / Redis-compatible)",
          "Cache, rate limiting, delivery of running chats",
          "Short-lived and in memory only: the messages of running chats, the member directory (name, email, avatar), authorization decisions, budget state"
        ],
        [
          "Langfuse",
          "Tracing of AI requests",
          "The AI's questions, answers and intermediate steps, including retrieved document excerpts; ratings"
        ],
        [
          "Hatchet",
          "Queue for background work",
          "Jobs and their intermediate state"
        ],
        [
          "ClamAV",
          "Malware scanning of attachments sent from outside",
          "None: scanned files are not stored"
        ]
      ]
    },
    "latent": [
      "Serper (Google search) (USA) — search queries derived from your questions; not wired to any code path today.",
      "Jina AI (Germany) — document excerpts for re-ranking search hits; not wired to any code path today.",
      "Weights & Biases (USA) — evaluation runs; not wired to any code path today.",
      "LangSmith (LangChain) (USA) — full AI prompts and responses, if tracing is enabled.",
      "Anthropic (direct, without OpenRouter) (USA) — chat messages and document excerpts, if a model is connected directly.",
      "Google Gemini (direct, without OpenRouter) (USA) — chat messages and document excerpts, if a model is connected directly."
    ],
    "publicSources": [
      "Federal Legal Information System (Federal Chancellery, Austria): search terms and identifiers of legal provisions derived from your questions",
      "Federal Office of Metrology and Surveying (Austria): the public address register is downloaded whole twice a year and stored with us; an address you type is looked up in our database only and never sent to the BEV",
      "Public registry of MCP servers: downloaded whole, updated every hour and stored with us; what you search for among the connectors is looked up in our database only. Our server fetches the picture of a service once for everybody from its public page, without anything about you",
      "Majestic Million (CC BY 3.0): the public ranking of the best-known websites is downloaded whole once a week at most, to order the directory of connectors; nothing of yours is sent"
    ],
    "build": [
      "GitHub (USA) — source-code hosting, CI pipelines, security scanning.",
      "Pulumi Cloud (Pulumi Corporation, USA) — the infrastructure's state and the operator's secrets (Pulumi ESC), among them the cluster credentials; no content from {productName}.",
      "Anthropic (USA) — AI assistant in development (Claude Code on issues and pull requests); receives source code, issue text and CI logs, no data from {productName}.",
      "Package registries, Helm charts and base images (PyPI, npm, Typst, Docker Hub, NVIDIA NGC, Debian/Node mirrors) — software dependencies fetched at build and deploy time.",
      "Let’s Encrypt (USA) — TLS certificates for the {productName} domains; receives only the domain names.",
      "ClamAV signatures (Cisco Talos) — malware signatures are downloaded; nothing is uploaded.",
      "Google Fonts — fonts are downloaded once at build time and self-hosted; your browser never contacts Google when using {productName}.",
      "Buffer (USA) — publishes our blog's posts on social networks once a person has approved them; receives only those posts, no data from {productName}."
    ]
  }
}

/** Where the application, its databases, its files and their backups run. */
export const HOSTED_IN: Record<'de' | 'en', string> = {"de": "Österreich (Wien)", "en": "Austria (Vienna)"}

/** The company every request passes on the platform's key, and the own key routed through it. */
export const MODEL_GATEWAY: { company: string; seatCountryId: string; credentialProvider: string } = {"company": "OpenRouter, Inc.", "seatCountryId": "US", "credentialProvider": "openrouter"}

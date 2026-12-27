GENERIC_ERROR_MESSAGE = (
    "Bei der Recherche zu Ihrer Frage ist ein Fehler aufgetreten. Bitte versuchen Sie es noch einmal."
)
GENERIC_ERROR_MESSAGE_EN = "Something went wrong while researching your question. Please try again."

ZDR_MODEL_REFUSED_MESSAGE = (
    "Diese Frage konnte nicht beantwortet werden, weil das eingestellte Modell keinen Anbieter "
    "ohne Datenspeicherung hat und Ihre Organisation Zero Data Retention verlangt. Eine "
    "Administratorin oder ein Administrator muss unter Organisation → Künstliche Intelligenz ein Modell mit "
    "Zero-Data-Retention-Anbieter wählen."
)
ZDR_MODEL_REFUSED_MESSAGE_EN = (
    "This question could not be answered: your organization's data policy requires zero data retention, "
    "and the selected model has no provider that offers it. An administrator has to choose a model with "
    "a zero data retention provider under Organization → Artificial intelligence."
)

OFFICE_KEY_LIMIT_MESSAGE = (
    "Ihr Büro hat sein Limit für KI-Anfragen erreicht, deshalb gibt es keine Antwort. Eine Administratorin oder "
    "ein Administrator kann es unter Organisation → Verbrauch & Budgets erhöhen. Nutzt das Büro einen eigenen "
    "OpenRouter-Schlüssel, gilt das Limit, das dort eingestellt ist."
)
OFFICE_KEY_LIMIT_MESSAGE_EN = (
    "Your office has reached its limit for AI requests, so there is no answer. An administrator can raise it under "
    "Organization → Usage & budgets. If the office uses its own OpenRouter key, the limit set there applies."
)
OFFICE_KEY_UNAVAILABLE_MESSAGE = (
    "Der KI-Zugang Ihres Büros ist gerade nicht verfügbar, deshalb gibt es keine Antwort. Bitte versuchen Sie es in "
    "einigen Minuten noch einmal. Nutzt das Büro einen eigenen Schlüssel, kann eine Administratorin oder ein "
    "Administrator ihn unter Organisation → Künstliche Intelligenz prüfen."
)
OFFICE_KEY_UNAVAILABLE_MESSAGE_EN = (
    "Your office's AI access is not available at the moment, so there is no answer. Please try again in a few "
    "minutes. If the office uses its own key, an administrator can check it under Organization → Artificial "
    "intelligence."
)
BUDGET_SPENT_MESSAGE = (
    "Das Nutzungsbudget ist aufgebraucht, deshalb endet die Antwort hier. Eine Administratorin oder ein Administrator "
    "kann es unter Organisation → Verbrauch & Budgets erhöhen."
)
BUDGET_SPENT_MESSAGE_EN = (
    "The usage budget is used up, so the answer stops here. An administrator can raise it under Organization → "
    "Usage & budgets."
)

NO_RESPONSE_TEXT = "Es wurde keine Antwort erzeugt."

NON_ANSWER_PREFIXES: tuple[str, ...] = (
    NO_RESPONSE_TEXT,
    GENERIC_ERROR_MESSAGE,
    GENERIC_ERROR_MESSAGE_EN,
    ZDR_MODEL_REFUSED_MESSAGE,
    ZDR_MODEL_REFUSED_MESSAGE_EN,
    OFFICE_KEY_LIMIT_MESSAGE,
    OFFICE_KEY_LIMIT_MESSAGE_EN,
    OFFICE_KEY_UNAVAILABLE_MESSAGE,
    OFFICE_KEY_UNAVAILABLE_MESSAGE_EN,
    BUDGET_SPENT_MESSAGE,
    BUDGET_SPENT_MESSAGE_EN,
)

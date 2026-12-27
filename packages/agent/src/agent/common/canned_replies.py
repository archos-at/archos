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

NO_RESPONSE_TEXT = "Es wurde keine Antwort erzeugt."

NON_ANSWER_PREFIXES: tuple[str, ...] = (
    NO_RESPONSE_TEXT,
    GENERIC_ERROR_MESSAGE,
    GENERIC_ERROR_MESSAGE_EN,
    ZDR_MODEL_REFUSED_MESSAGE,
    ZDR_MODEL_REFUSED_MESSAGE_EN,
)

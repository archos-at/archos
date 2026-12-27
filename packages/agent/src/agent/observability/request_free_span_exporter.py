from typing import override

from nat.data_models.intermediate_step import IntermediateStep
from nat.plugins.opentelemetry.otlp_span_redaction_adapter_exporter import OTLPSpanHeaderRedactionAdapterExporter

REQUEST_ATTRIBUTES_KEY = "request_attributes"


class RequestFreeSpanExporter(OTLPSpanHeaderRedactionAdapterExporter):
    """The toolkit copies the whole HTTP request, sign-in headers and cookies with it, into every span's metadata.

    It is taken out before the metadata reaches the span, so no export has it, nor a log line about a failed one.
    """

    @override
    def _process_start_event(self, event: IntermediateStep) -> None:
        super()._process_start_event(event)
        metadata = self._metadata_stack.get(event.UUID)
        provided = metadata.get("provided_metadata") if metadata else None
        if isinstance(provided, dict):
            metadata["provided_metadata"] = {
                key: value for key, value in provided.items() if key != REQUEST_ATTRIBUTES_KEY
            }

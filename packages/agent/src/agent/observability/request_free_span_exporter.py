from typing import override

from nat.data_models.intermediate_step import IntermediateStep
from nat.plugins.opentelemetry.otlp_span_redaction_adapter_exporter import OTLPSpanHeaderRedactionAdapterExporter

REQUEST_ATTRIBUTES_KEY = "request_attributes"


class RequestFreeSpanExporter(OTLPSpanHeaderRedactionAdapterExporter):
    """The toolkit copies the whole HTTP request into every span's metadata; this takes it out at the start."""

    @override
    def _process_start_event(self, event: IntermediateStep) -> None:
        super()._process_start_event(event)
        metadata = self._metadata_stack.get(event.UUID)
        provided = metadata.get("provided_metadata") if metadata else None
        if isinstance(provided, dict):
            metadata["provided_metadata"] = {
                key: value for key, value in provided.items() if key != REQUEST_ATTRIBUTES_KEY
            }

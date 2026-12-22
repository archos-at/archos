import re

from nat.data_models.span import Span
from nat.observability.processor.processor import Processor

GRAPH_STEP = re.compile(r"^(model|tools|\w+Middleware\.(before|after)_(model|agent))$")
STATE_ATTRIBUTES = ("input.value", "nat.metadata")
DROPPED = "[graph state, on the generation and tool observations]"


class GraphStateProcessor(Processor[Span, Span]):
    async def process(self, item: Span) -> Span:
        kind = str(item.attributes.get("nat.event_type", ""))
        if kind.startswith("FUNCTION") and GRAPH_STEP.match(item.name or ""):
            item.attributes.update({key: DROPPED for key in STATE_ATTRIBUTES if key in item.attributes})
        return item

import pytest

from agent.observability.otlp_resource import signal_endpoint


@pytest.mark.parametrize(
    "configured",
    [
        "http://otel-collector:4318/v1/traces",  # what Pulumi injects
        "http://otel-collector:4318/v1/traces/",
        "http://otel-collector:4318/v1/logs",
        "http://otel-collector:4318",
        " http://otel-collector:4318/ ",
    ],
)
@pytest.mark.parametrize("signal", ["traces", "logs", "metrics"])
def test_every_signal_is_a_sibling_on_the_same_collector(configured, signal):
    assert signal_endpoint(configured, signal) == f"http://otel-collector:4318/v1/{signal}"

from agent.tokenomics.report._report_stats import _latency_stats
from agent.tokenomics.report._report_stats import _load_csv_predictions
from agent.tokenomics.report._report_stats import _pct


def test_pct_two_values_median():
    assert _pct([10.0, 20.0], 50) == 15.0


def test_latency_stats_non_empty():
    out = _latency_stats([0.1, 0.2])
    assert out["count"] == 2
    assert out["mean_ms"] == 150.0
    assert out["max_ms"] == 200.0
    assert out["p50_ms"] == 150.0


def test_load_csv_predictions_parses_llm_start_rows(tmp_path):
    sub = tmp_path / "run"
    sub.mkdir()
    trace = sub / "all_requests_profiler_traces.json"
    trace.write_text("[]")
    csv_file = sub / "standardized_data_all.csv"
    csv_file.write_text(
        "event_type,UUID,NOVA-Predicted-OSL\nLLM_START,u-1,12.5\nTOOL_START,u-2,99\nLLM_START,u-3,not_a_float\n"
    )
    got = _load_csv_predictions(str(trace))
    assert got == {"u-1": 12.5}

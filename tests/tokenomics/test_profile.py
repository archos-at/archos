from agent.tokenomics.profile import PHASE_ORCHESTRATOR
from agent.tokenomics.profile import PhaseStats


def test_phase_stats_derived_fields():
    ps = PhaseStats(
        phase=PHASE_ORCHESTRATOR,
        model="m",
        prompt_tokens=100,
        cached_tokens=25,
        completion_tokens=50,
    )
    assert ps.uncached_tokens == 75
    assert ps.cache_hit_rate == 0.25
    assert ps.total_tokens == 150


def test_phase_stats_cache_hit_rate_zero_prompt():
    ps = PhaseStats(phase=PHASE_ORCHESTRATOR, model="m", prompt_tokens=0, cached_tokens=0)
    assert ps.cache_hit_rate == 0.0

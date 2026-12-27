from unittest.mock import MagicMock

import pytest
from agent_testing.background_posts import background_posts_inline  # noqa: F401 - autouse
from agent_testing.shared_results import results_shared_between_workers  # noqa: F401 - autouse

from agent.common.llm_provider import LLMProvider
from tests.conftest import _isolate_shared_cache  # noqa: F401
from tests.conftest import _no_live_decisions  # noqa: F401
from tests.conftest import _no_retrieval_round_from_another_test  # noqa: F401
from tests.conftest import _no_turn_inputs_from_another_test  # noqa: F401
from tests.conftest import emitted  # noqa: F401
from tests.conftest import fresh_qdrant_store  # noqa: F401
from tests.conftest import qdrant_store  # noqa: F401
from tests.conftest import strict_provider_llm  # noqa: F401


@pytest.fixture
def mock_llm():
    llm = MagicMock()
    llm.ainvoke = MagicMock()
    return llm


@pytest.fixture
def llm_provider(mock_llm):
    provider = LLMProvider()
    provider.set_default(mock_llm)
    return provider

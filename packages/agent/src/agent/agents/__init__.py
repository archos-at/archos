from agent.lazy_exports import lazy_exports
from agent.legacy_paths import install_legacy_paths

install_legacy_paths()

_LAZY: dict[str, str] = {}

__all__: list[str] = []


__getattr__ = lazy_exports(__name__, _LAZY)

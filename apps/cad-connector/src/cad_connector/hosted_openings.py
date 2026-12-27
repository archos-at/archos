from collections.abc import Mapping

from cad_connector.asked_elements import as_elements
from cad_connector.element_drafts import ElementDraft
from cad_connector.instances import Instance
from cad_connector.wire import CallFailed

HOSTED = {"Wall": ("Door", "Window"), "Roof": ("Skylight",), "Shell": ("Skylight",)}
HOSTS_FLAG = {"Door": "hasDoor", "Window": "hasWindow"}


async def hosted_openings(instance: Instance, hosts: Mapping[str, ElementDraft]) -> dict[str, list[str]]:
    found: dict[str, list[str]] = {}
    for host, kinds in HOSTED.items():
        for kind in kinds:
            flag = HOSTS_FLAG.get(kind, "")
            own = [guid for guid, one in hosts.items() if one.kind == host and one.before.get(flag) is not False]
            if own:
                found.setdefault(kind, []).extend(await _connected(instance, own, kind))
    return found


async def _connected(instance: Instance, hosts: list[str], kind: str) -> list[str]:
    asked = {"elements": as_elements(hosts), "connectedElementType": kind}
    try:
        answer = await instance.archicad.call("elements_get_connected_elements", asked)
    except CallFailed as error:
        if error.code not in ("archicad", "refused"):
            raise
        return []
    lists = [one.get("elements", []) for one in answer.get("connectedElements", [])]
    return [one["elementId"]["guid"].upper() for some in lists for one in some]

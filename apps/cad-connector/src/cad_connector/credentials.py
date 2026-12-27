import contextlib

import keyring
from keyring.errors import KeyringError, PasswordDeleteError
from pydantic import BaseModel, ValidationError

SERVICE = "cad-connector"
LOCAL_MACHINE = "local machine"


class NoCredentialStore(Exception):
    pass


class Credential(BaseModel):
    token: str
    person_name: str
    organization_name: str

    def __repr__(self) -> str:
        return "Credential(…)"

    __str__ = __repr__


class CredentialStore:
    def __init__(self, origin: str) -> None:
        self.origin = origin

    def read(self) -> Credential | None:
        stored = self._ask(keyring.get_password)
        if stored is None:
            return None
        try:
            return Credential.model_validate_json(stored)
        except ValidationError:
            return None

    def write(self, credential: Credential) -> None:
        store = keyring.get_keyring()
        if hasattr(store, "persist"):
            store.persist = LOCAL_MACHINE
        self._ask(keyring.set_password, credential.model_dump_json())

    def forget(self) -> None:
        with contextlib.suppress(PasswordDeleteError):
            self._ask(keyring.delete_password)

    def _ask(self, action, *values: str) -> str | None:
        try:
            return action(SERVICE, self.origin, *values)
        except PasswordDeleteError:
            raise
        except KeyringError as error:
            raise NoCredentialStore("The credential store of this computer cannot be used.") from error

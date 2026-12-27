import asyncio
import json
import logging
import threading
import time
import urllib.request
from typing import Any

import jwt

logger = logging.getLogger(__name__)

_ALGORITHMS = ["RS256"]
_MAX_FETCH_BYTES = 64 << 10  # 64 KB cap on the JWKS response
_REFETCH_PAUSE_SECONDS = 60


def _key_id(token: str) -> str | None:
    try:
        return jwt.get_unverified_header(token).get("kid")
    except Exception:
        return None


class JWTValidator:
    def __init__(self, issuer: str, jwks_uri: str, jwks_cache_ttl: int = 6 * 3600) -> None:
        self.issuer = issuer
        self.jwks_uri = jwks_uri
        self._jwks_cache_ttl = jwks_cache_ttl

        self._cached_keys: list[tuple[str | None, Any]] = []
        self._jwks_keys_fetched_at = float("-inf")
        self._jwks_asked_at = float("-inf")
        self._jwks_lock = threading.Lock()

    def can_handle(self, token: str) -> bool:
        parts = token.split(".")
        return len(parts) == 3

    def _fetch_jwks_keys(self) -> list[tuple[str | None, Any]]:
        # The address is the sign-in provider's with our own client id, never a value of the token.
        # nosemgrep: python.lang.security.audit.dynamic-urllib-use-detected.dynamic-urllib-use-detected
        with urllib.request.urlopen(self.jwks_uri, timeout=10) as resp:  # noqa: S310
            raw = resp.read(_MAX_FETCH_BYTES + 1)
            if len(raw) > _MAX_FETCH_BYTES:
                logger.warning(
                    "JWKS response from %s exceeded %d-byte cap; truncating",
                    self.jwks_uri,
                    _MAX_FETCH_BYTES,
                )
                raw = raw[:_MAX_FETCH_BYTES]
            data = json.loads(raw)

        keys: list[tuple[str | None, Any]] = []
        for key_data in data.get("keys", []):
            if "use" not in key_data:
                key_data = {**key_data, "use": "sig"}
            try:
                jwk = jwt.PyJWK.from_dict(key_data)
                keys.append((key_data.get("kid"), jwk))
            except Exception as e:
                logger.debug("Skipping unparseable JWK: %s", e)

        logger.debug("Loaded %d JWK(s) from %s", len(keys), self.jwks_uri)
        return keys

    def _refresh_keys(self) -> None:
        now = time.monotonic()
        if self._cached_keys and now - self._jwks_asked_at < _REFETCH_PAUSE_SECONDS:
            return
        self._jwks_asked_at = now
        try:
            keys = self._fetch_jwks_keys()
        except Exception as e:
            logger.warning("JWKS fetch failed, keeping the %d known key(s): %s", len(self._cached_keys), e)
            return
        if not keys:
            logger.warning("No usable key in the JWKS, keeping the %d known", len(self._cached_keys))
            return
        self._cached_keys = keys
        self._jwks_keys_fetched_at = now

    def _known_key(self, kid: str | None) -> Any | None:
        if kid is None:
            return self._cached_keys[0][1] if self._cached_keys else None
        return next((jwk for key_kid, jwk in self._cached_keys if key_kid == kid), None)

    def _get_signing_key(self, token: str) -> Any | None:
        kid = _key_id(token)
        with self._jwks_lock:
            if time.monotonic() - self._jwks_keys_fetched_at > self._jwks_cache_ttl:
                self._refresh_keys()
            key = self._known_key(kid)
            if key is None and self._cached_keys:
                logger.debug("kid %s not in cached keys, refreshing JWKS", kid)
                self._refresh_keys()
                key = self._known_key(kid)
            return key

    async def validate(self, token: str) -> tuple[dict[str, Any] | None, str | None]:
        try:
            signing_key = await asyncio.to_thread(self._get_signing_key, token)
            if signing_key is None:
                return (None, "token_invalid")

            claims = jwt.decode(
                token,
                signing_key.key,
                algorithms=_ALGORITHMS,
                issuer=self.issuer,
                options={"verify_exp": True, "verify_aud": False},
            )
            user = {
                **claims,
                "type": "jwt",
                "sub": claims.get("sub"),
                "email": claims.get("email"),
                "name": claims.get("name"),
                "token": token,
            }
            return (user, None)

        except jwt.ExpiredSignatureError:
            logger.info("JWT expired")
            return (None, "token_expired")
        except jwt.InvalidTokenError as exc:
            logger.warning("JWT rejected: %s", exc)
            return (None, "token_invalid")
        except Exception as exc:
            logger.warning("JWT validation error: %s", exc)
            return (None, "token_invalid")

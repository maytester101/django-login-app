"""
Minimal HTTP client for OpenClaw runners.

Uses only the Python standard library. Mirrors the safety guards used by
the existing Testing Platform runner (see
frontend/app/api/agents/run/route.ts):

  * Never sends a request body on GET or HEAD requests, even if one was
    accidentally supplied in a check definition.
  * Empty dicts/None bodies are treated as "no body".
  * The cookie jar is shared across requests in a single session, so CSRF
    + sessionid cookies flow correctly between calls.
"""

from __future__ import annotations

import http.cookiejar
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from typing import Any


@dataclass
class HttpResponse:
    status: int
    headers: dict[str, str]
    text: str
    elapsed_ms: int
    parsed_json: Any | None


class HttpSession:
    """A single-session HTTP client with shared cookie jar."""

    def __init__(self, base_url: str, *, origin: str | None = None) -> None:
        self.base_url = base_url.rstrip("/")
        self.origin = origin or self.base_url
        self._cookie_jar = http.cookiejar.CookieJar()
        self._opener = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(self._cookie_jar),
            _NoRedirectHandler(),
        )
        self._csrf_token: str | None = None

    def cookies(self) -> dict[str, str]:
        return {cookie.name: cookie.value for cookie in self._cookie_jar}

    def csrf_token(self) -> str | None:
        return self._csrf_token

    def refresh_csrf(self, path: str = "/api/csrf/") -> HttpResponse:
        response = self.request("GET", path)
        if response.parsed_json and isinstance(response.parsed_json, dict):
            token = response.parsed_json.get("csrfToken") or response.parsed_json.get("csrf_token")
            if isinstance(token, str) and token:
                self._csrf_token = token
                return response
        token_from_cookie = self.cookies().get("csrftoken")
        if token_from_cookie:
            self._csrf_token = token_from_cookie
        return response

    def request(
        self,
        method: str,
        path: str,
        *,
        body: Any | None = None,
        extra_headers: dict[str, str] | None = None,
        send_csrf: bool | None = None,
        timeout_seconds: float = 20.0,
    ) -> HttpResponse:
        upper_method = method.upper()
        method_allows_body = upper_method not in {"GET", "HEAD"}
        has_body = bool(method_allows_body and body)
        if isinstance(body, dict) and len(body) == 0:
            has_body = False

        url = self.base_url + path if path.startswith("/") else f"{self.base_url}/{path}"
        encoded_body: bytes | None = None
        headers: dict[str, str] = {
            "Accept": "application/json",
            "Origin": self.origin,
        }
        if extra_headers:
            headers.update(extra_headers)
        if has_body:
            headers["Content-Type"] = "application/json"
            encoded_body = json.dumps(body).encode("utf-8")

        # Auto-send CSRF on mutating requests when we have a token, unless
        # the caller explicitly disabled it.
        if send_csrf is None:
            send_csrf = method_allows_body
        if send_csrf and self._csrf_token:
            headers["X-CSRFToken"] = self._csrf_token

        request = urllib.request.Request(
            url=url,
            data=encoded_body,
            headers=headers,
            method=upper_method,
        )

        started = time.perf_counter()
        try:
            with self._opener.open(request, timeout=timeout_seconds) as response:
                raw = response.read()
                status = response.status
                response_headers = {k: v for k, v in response.headers.items()}
        except urllib.error.HTTPError as exc:
            raw = exc.read() or b""
            status = exc.code
            response_headers = {k: v for k, v in exc.headers.items()} if exc.headers else {}
        elapsed_ms = int((time.perf_counter() - started) * 1000)

        text = raw.decode("utf-8", errors="replace")
        parsed: Any | None = None
        if text.strip():
            try:
                parsed = json.loads(text)
            except json.JSONDecodeError:
                parsed = None
        return HttpResponse(
            status=status,
            headers=response_headers,
            text=text,
            elapsed_ms=elapsed_ms,
            parsed_json=parsed,
        )


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Mirrors `redirect: 'manual'` so we see 3xx responses directly."""

    def redirect_request(self, *args, **kwargs):  # noqa: D401
        return None

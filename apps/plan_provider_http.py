"""Bounded HTTP transport shared by the plan suggestion providers."""

import json
from http.client import HTTPException
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

from django.views.decorators.debug import sensitive_variables


_TIMEOUT_SECONDS = 40
_MAX_RESPONSE_BYTES = 256 * 1024


class PlanSuggestionError(Exception):
    def __init__(self, message, *, code):
        super().__init__(message)
        self.code = code


class _RejectRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        # A provider's redirect must never forward the credential or member data.
        return None


@sensitive_variables("headers", "payload", "request", "data")
def post_json(url, payload, headers, *, provider_name):
    request = Request(
        url,
        data=json.dumps(payload, allow_nan=False).encode("utf-8"),
        headers={**headers, "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with build_opener(_RejectRedirects()).open(request, timeout=_TIMEOUT_SECONDS) as response:
            data = response.read(_MAX_RESPONSE_BYTES + 1)
    except HTTPError as exc:
        if exc.code in (401, 403):
            raise PlanSuggestionError(
                f"{provider_name} rejected the API key or project access.", code="provider_auth",
            ) from None
        if exc.code in (402, 429):
            raise PlanSuggestionError(
                f"{provider_name} reached a usage or billing limit.", code="provider_rate_limited",
            ) from None
        raise PlanSuggestionError(f"{provider_name} could not generate a plan.", code="provider_unavailable") from None
    except URLError as exc:
        if isinstance(exc.reason, TimeoutError):
            raise PlanSuggestionError(f"The {provider_name} request timed out.", code="provider_timeout") from None
        raise PlanSuggestionError(f"Could not reach {provider_name}.", code="provider_unavailable") from None
    except TimeoutError:
        raise PlanSuggestionError(f"The {provider_name} request timed out.", code="provider_timeout") from None
    except (OSError, HTTPException, ValueError):
        raise PlanSuggestionError(f"Could not reach {provider_name}.", code="provider_unavailable") from None

    if len(data) > _MAX_RESPONSE_BYTES:
        raise PlanSuggestionError(f"{provider_name} returned an oversized response.", code="invalid_suggestion")
    try:
        return json.loads(data)
    except (ValueError, RecursionError):
        raise PlanSuggestionError(f"{provider_name} returned an unreadable response.", code="invalid_suggestion") from None

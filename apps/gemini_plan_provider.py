"""Google Gemini's structured-output adapter for plan suggestions."""

import json

from django.views.decorators.debug import sensitive_variables

from apps.plan_provider_http import PlanSuggestionError, post_json


_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent"
_MAX_CATALOG_ENUM_IDS = 64
_BLOCKED_FINISH_REASONS = (
    "SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "ESCALATION",
)


def _response_schema(schema):
    # A full catalog enum multiplies the grammar states for repeated meals
    # and exercises. The prompt supplies the IDs and the app checks every
    # returned ID against that exact catalog before exposing a suggestion.
    definitions = schema.get("$defs", {})
    catalog_ids = definitions.get("catalog_id", {}).get("enum", ())
    if len(catalog_ids) <= _MAX_CATALOG_ENUM_IDS:
        return schema
    return {
        **schema,
        "$defs": {
            **definitions,
            "catalog_id": {
                "type": "integer",
                "minimum": 1,
                "description": "Use an ID from the provided catalog.",
            },
        },
    }


def _read_output(response):
    try:
        blocked_prompt = response.get("promptFeedback", {}).get("blockReason")
        if blocked_prompt not in (None, "BLOCK_REASON_UNSPECIFIED"):
            raise PlanSuggestionError(
                "Google Gemini could not suggest a plan for these details.", code="provider_refused",
            )
        candidates = response["candidates"]
        if not isinstance(candidates, list) or len(candidates) != 1:
            raise ValueError
        candidate = candidates[0]
        finish_reason = candidate.get("finishReason")
        if finish_reason in _BLOCKED_FINISH_REASONS:
            raise PlanSuggestionError(
                "Google Gemini could not suggest a plan for these details.", code="provider_refused",
            )
        if finish_reason == "MALFORMED_RESPONSE":
            raise ValueError
        if finish_reason != "STOP":
            raise PlanSuggestionError(
                "Google Gemini did not finish the suggestion. Try again.", code="incomplete_suggestion",
            )
        parts = candidate["content"]["parts"]
        if not isinstance(parts, list):
            raise ValueError
        draft = json.loads("".join(part["text"] for part in parts if not part.get("thought")))
        if not isinstance(draft, dict):
            raise ValueError
        return draft
    except (AttributeError, KeyError, TypeError, ValueError, RecursionError):
        raise PlanSuggestionError(
            "Google Gemini returned an unreadable suggestion.", code="invalid_suggestion",
        ) from None


@sensitive_variables("api_key", "context", "response")
def request_plan(api_key, *, instructions, context, schema):
    response = post_json(
        _ENDPOINT,
        {
            "systemInstruction": {"parts": [{"text": instructions}]},
            "contents": [{"role": "user", "parts": [{"text": context}]}],
            "generationConfig": {
                "maxOutputTokens": 6000,
                "thinkingConfig": {"thinkingLevel": "LOW"},
                "responseFormat": {
                    "text": {"mimeType": "APPLICATION_JSON", "schema": _response_schema(schema)},
                },
            },
        },
        {"x-goog-api-key": api_key},
        provider_name="Google Gemini",
    )
    return _read_output(response)

"""Anthropic Messages adapter for structured plan suggestions."""

import json

from django.views.decorators.debug import sensitive_variables

from apps.plan_provider_http import PlanSuggestionError, post_json


_MESSAGES_URL = "https://api.anthropic.com/v1/messages"
_MODEL = "claude-haiku-5-5"
_MAX_OUTPUT_TOKENS = 5000
_UNSUPPORTED_LIMITS = ("minimum", "maximum", "maxItems")


def _anthropic_schema(schema):
    """Keep the shared structure and express unsupported bounds as instructions."""
    adapted = schema.copy()
    for field in ("properties", "$defs"):
        if field in schema:
            adapted[field] = {key: _anthropic_schema(child) for key, child in schema[field].items()}
    if "items" in schema:
        adapted["items"] = _anthropic_schema(schema["items"])

    limits = {key: adapted.pop(key) for key in _UNSUPPORTED_LIMITS if key in schema}
    if schema.get("minItems", 0) > 1:
        limits["minItems"] = schema["minItems"]
        adapted["minItems"] = 1
    if limits:
        description = adapted.get("description", "")
        adapted["description"] = f"{description} Follow these JSON Schema limits {json.dumps(limits)}.".strip()
    return adapted


@sensitive_variables("api_key", "context", "response", "text", "draft")
def request_plan(api_key, *, instructions, context, schema):
    response = post_json(
        _MESSAGES_URL,
        {
            "model": _MODEL,
            "max_tokens": _MAX_OUTPUT_TOKENS,
            "system": instructions,
            "messages": [{"role": "user", "content": context}],
            "output_config": {
                "effort": "low",
                "format": {"type": "json_schema", "schema": _anthropic_schema(schema)},
            },
        },
        {"x-api-key": api_key, "anthropic-version": "2023-06-01"},
        provider_name="Anthropic",
    )
    if not isinstance(response, dict):
        raise PlanSuggestionError("Anthropic returned an unreadable suggestion.", code="invalid_suggestion")

    stop_reason = response.get("stop_reason")
    if stop_reason == "refusal":
        raise PlanSuggestionError("Anthropic could not suggest a plan for these details.", code="provider_refused")
    if stop_reason != "end_turn":
        raise PlanSuggestionError(
            "Anthropic did not finish the suggestion. Try again.", code="incomplete_suggestion"
        )

    try:
        text = "".join(block["text"] for block in response["content"] if block["type"] == "text")
        draft = json.loads(text)
        if not isinstance(draft, dict):
            raise ValueError
    except (KeyError, TypeError, ValueError, RecursionError):
        raise PlanSuggestionError(
            "Anthropic returned an unreadable suggestion.", code="invalid_suggestion"
        ) from None
    return draft

from base64 import urlsafe_b64encode
from math import isfinite

from cryptography.fernet import Fernet, InvalidToken, MultiFernet
from django.conf import settings
from django.shortcuts import get_object_or_404
from django.utils.crypto import salted_hmac
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from django.views.decorators.debug import sensitive_variables
from rest_framework import serializers, status
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.accounts.models import HealthCondition
from apps.accounts.permissions import IsAdmin, IsTrainer, visible_members
from apps.diet.models import DietPlan
from apps.diet.serializers import DietSuggestionSerializer
from apps.plan_provider_http import PlanSuggestionError
from apps.plan_suggestions import suggest_plan
from apps.workouts.serializers import WorkoutSuggestionSerializer

from .models import PlanSuggestionSettings
from .plan_suggestion_context import catalog_ids, suggestion_context


GYM_SETTINGS_ID = 1
PROVIDER_ERROR_STATUSES = {
    "configuration_invalid": status.HTTP_503_SERVICE_UNAVAILABLE,
    "provider_timeout": status.HTTP_504_GATEWAY_TIMEOUT,
}
MEASUREMENT_FIELDS = {
    "height_cm": "height_cm",
    "weight_kg": "latest_weight_kg",
    "waist_cm": "latest_waist_cm",
    "hips_cm": "latest_hips_cm",
    "chest_cm": "latest_chest_cm",
    "arm_cm": "latest_arm_cm",
    "thigh_cm": "latest_thigh_cm",
}


@sensitive_variables()
def _cipher(secret):
    key = salted_hmac("gym.plan-suggestions.api-key", "", secret=secret, algorithm="sha256").digest()
    return Fernet(urlsafe_b64encode(key))


class PlanSuggestionSettingsSerializer(serializers.Serializer):
    provider = serializers.ChoiceField(
        choices=PlanSuggestionSettings.Provider.choices, default=PlanSuggestionSettings.Provider.OPENAI,
    )
    api_key = serializers.RegexField(r"\A[!-~]+\Z", max_length=512, write_only=True)

    def validate(self, attrs):
        if self.initial_data.keys() - self.fields.keys():
            raise serializers.ValidationError("Unknown plan suggestion setting.")
        return attrs


class PlanSuggestionRequestSerializer(serializers.Serializer):
    member_id = serializers.IntegerField(min_value=1, max_value=2**63 - 1)
    plan_type = serializers.ChoiceField(choices=["workout", "diet"])
    diet_kind = serializers.ChoiceField(choices=DietPlan.Kind.values, required=False)
    expected_provider = serializers.ChoiceField(
        choices=PlanSuggestionSettings.Provider.choices, default=PlanSuggestionSettings.Provider.OPENAI,
    )

    def validate(self, attrs):
        if self.initial_data.keys() - self.fields.keys():
            raise serializers.ValidationError("Unknown plan suggestion field.")
        if attrs["plan_type"] != "diet" and "diet_kind" in attrs:
            raise serializers.ValidationError({"diet_kind": "Only diet plans have a diet kind."})
        return attrs


def _configuration_status():
    provider = PlanSuggestionSettings.objects.filter(pk=GYM_SETTINGS_ID).values_list("provider", flat=True).first()
    return Response({"configured": provider is not None, "provider": provider or PlanSuggestionSettings.Provider.OPENAI})


def _suggestion_response(draft, plan_type, catalog):
    metadata = {field: draft[field] for field in ("name", "goal", "description")}
    content = {field: value for field, value in draft.items() if field not in metadata}
    if plan_type == "workout":
        serializer = WorkoutSuggestionSerializer(data=content)
    else:
        kind = DietPlan.Kind.ALLOWED if plan_type == "allowed_foods" else DietPlan.Kind.WEEKLY
        serializer = DietSuggestionSerializer(data=content, context={"kind": kind})
    by_id = {item["id"]: item for item in catalog}
    if not serializer.is_valid():
        raise PlanSuggestionError("The provider returned an invalid suggestion. Try again.", code="invalid_suggestion")
    used_ids = set(catalog_ids(content, plan_type))
    if not used_ids <= by_id.keys():
        raise PlanSuggestionError("The provider used an item outside the supplied catalog.", code="invalid_suggestion")
    return {
        **metadata,
        "suggestion": content,
        "catalog": {
            item_id: {field: value for field, value in by_id[item_id].items() if field in {"name", "unit"}}
            for item_id in sorted(used_ids)
        },
    }


@method_decorator(never_cache, name="dispatch")
class PlanSuggestionSettingsView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request):
        return _configuration_status()

    @sensitive_variables("serializer", "api_key")
    def patch(self, request):
        serializer = PlanSuggestionSettingsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        provider = serializer.validated_data["provider"]
        api_key = serializer.validated_data["api_key"]
        encrypted = _cipher(settings.SECRET_KEY).encrypt(api_key.encode("ascii")).decode("ascii")
        PlanSuggestionSettings.objects.update_or_create(
            pk=GYM_SETTINGS_ID, defaults={"provider": provider, "encrypted_api_key": encrypted},
        )
        return Response({"configured": True, "provider": provider})

    def delete(self, request):
        PlanSuggestionSettings.objects.filter(pk=GYM_SETTINGS_ID).delete()
        return Response({"configured": False, "provider": PlanSuggestionSettings.Provider.OPENAI})


@method_decorator(never_cache, name="dispatch")
class PlanSuggestionView(APIView):
    permission_classes = [IsTrainer]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "plan_suggestion"

    def get_throttles(self):
        return super().get_throttles() if self.request.method == "POST" else []

    def get(self, request):
        return _configuration_status()

    @sensitive_variables("api_key", "measurements", "conditions", "history", "draft", "suggestion")
    def post(self, request):
        serializer = PlanSuggestionRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        configuration = PlanSuggestionSettings.objects.filter(pk=GYM_SETTINGS_ID).values_list(
            "provider", "encrypted_api_key",
        ).first()
        if configuration is None:
            return Response(
                {"code": "suggestions_disabled", "detail": "Plan suggestions are disabled for this gym."},
                status=status.HTTP_409_CONFLICT,
            )
        provider, encrypted = configuration
        if provider != data["expected_provider"]:
            return Response(
                {"code": "provider_changed", "detail": "The provider changed. Reload the member profile and try again."},
                status=status.HTTP_409_CONFLICT,
            )

        member = get_object_or_404(
            visible_members(request.user).only("height_cm").prefetch_related("measurements"),
            pk=data["member_id"],
        )
        cipher = MultiFernet(_cipher(secret) for secret in [settings.SECRET_KEY, *settings.SECRET_KEY_FALLBACKS])
        try:
            api_key = cipher.decrypt(encrypted.encode("ascii")).decode("ascii")
        except (InvalidToken, UnicodeError):
            return Response(
                {"code": "configuration_invalid", "detail": "A gym admin needs to save the provider key again."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        measurements = {}
        for field, attribute in MEASUREMENT_FIELDS.items():
            value = getattr(member, attribute)
            if value is not None and isfinite(value) and value > 0:
                measurements[field] = value
        # Health condition notes and write-in descriptions can contain identifying details.
        codes = member.health_conditions.filter(condition__in=HealthCondition.Condition.values)
        conditions = sorted(set(codes.values_list("condition", flat=True)))
        plan_type = "allowed_foods" if data.get("diet_kind") == DietPlan.Kind.ALLOWED else data["plan_type"]
        history, catalog = suggestion_context(member, plan_type)
        if not catalog:
            return Response(
                {"code": "catalog_empty", "detail": "Add items to the relevant gym catalog before requesting a suggestion."},
                status=status.HTTP_409_CONFLICT,
            )

        try:
            draft = suggest_plan(
                api_key=api_key,
                provider=provider,
                plan_type=plan_type,
                measurements=measurements,
                health_conditions=conditions,
                recent_plans=history,
                catalog=catalog,
            )
            suggestion = _suggestion_response(draft, plan_type, catalog)
        except PlanSuggestionError as exc:
            error_status = PROVIDER_ERROR_STATUSES.get(exc.code, status.HTTP_502_BAD_GATEWAY)
            return Response({"code": exc.code, "detail": str(exc)}, status=error_status)
        return Response(suggestion)

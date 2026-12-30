import json
from datetime import date, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch
from urllib.parse import urlencode

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import SimpleTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import BodyMeasurement, HealthCondition, User
from apps.diet.models import AllowedFood, DietAssignment, DietDay, DietItem, DietPlan, Food, Meal
from apps.moves.models import Move
from apps.plan_provider_http import PlanSuggestionError
from apps.workouts.models import WorkoutAssignment, WorkoutDay, WorkoutDayExercise, WorkoutPlan

from . import system_resources
from .models import BackupDownloadTicket, GymBranding, PlanSuggestionSettings


class BrandingTests(APITestCase):
    url = "/api/config/branding/"
    chat_media_url = "/api/config/chat-media/"

    def sign_in(self, role):
        user = get_user_model().objects.create(username=role, national_id=str(self.user_count), role=role)
        self.user_count += 1
        self.client.force_authenticate(user)

    def setUp(self):
        self.user_count = 1

    def test_only_gym_admins_can_publish(self):
        change = {"name": "Demo Club"}
        self.assertEqual(self.client.patch(self.url, change, format="json").status_code, 401)
        self.assertEqual(self.client.patch(self.chat_media_url, {}, format="json").status_code, 401)
        for role in ("member", "trainer", "accounting"):
            self.sign_in(role)
            self.assertEqual(self.client.patch(self.url, change, format="json").status_code, 403)
            self.assertEqual(self.client.patch(self.chat_media_url, {}, format="json").status_code, 403)
        self.assertFalse(GymBranding.objects.exists())


    def test_chat_media_defaults_limits_and_never_delete(self):
        defaults = {"chat_media_max_size_mb": 25, "chat_media_retention_days": 30}
        self.assertEqual(self.client.get("/api/config/").data["chat_media"], defaults)
        self.sign_in("admin")
        self.client.patch(self.url, {"name": "Demo Club"}, format="json")
        self.assertEqual(self.client.get(self.chat_media_url).data, defaults)
        for field, value in (
            ("chat_media_max_size_mb", 0),
            ("chat_media_max_size_mb", 101),
            ("chat_media_max_size_mb", None),
            ("chat_media_retention_days", 0),
            ("chat_media_retention_days", 36501),
        ):
            with self.subTest(field=field, value=value):
                response = self.client.patch(self.chat_media_url, {field: value}, format="json")
                self.assertEqual(response.status_code, 400)
        self.assertEqual(self.client.get(self.chat_media_url).data, defaults)

        response = self.client.patch(self.chat_media_url, {"chat_media_retention_days": None}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, {**defaults, "chat_media_retention_days": None})
        response = self.client.patch(self.chat_media_url, {"chat_media_max_size_mb": 100}, format="json")
        self.assertEqual(response.status_code, 200)

        self.client.force_authenticate(None)
        config = self.client.get("/api/config/").data
        self.assertEqual(config["chat_media"], {"chat_media_max_size_mb": 100, "chat_media_retention_days": None})
        self.assertEqual(config["branding"], {"name": "Demo Club"})

    def test_partial_edits_resets_and_public_read(self):
        self.sign_in("admin")
        initial = {
            "name": "Demo Club", "tagline": "A gym", "note": "", "ticker": [],
            "greetings": ["سلام {name}"], "scheme": "forest",
            "light_colors": {"canvas": "#eeffee", "accent-soft": "#12345624"},
            "dark_colors": {"ink": "#ffffff"},
        }
        response = self.client.patch(self.url, initial, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, initial)
        change = {"name": None, "light_colors": {"canvas": None, "surface": "#fedcba"}}
        response = self.client.patch(self.url, change, format="json")
        expected = {**initial, "light_colors": {"surface": "#fedcba", "accent-soft": "#12345624"}}
        del expected["name"]
        self.assertEqual(response.data, expected)
        self.client.force_authenticate(None)
        self.client.credentials(HTTP_AUTHORIZATION="Bearer stale.token.value")
        public = self.client.get("/api/config/")
        self.assertEqual(public.status_code, 200)
        self.assertEqual(public.data["branding"], expected)

    def test_bad_changes_are_atomic(self):
        self.sign_in("admin")
        for invalid in (
            {"scheme": "missing"}, {"light_colors": {"canvas": "blue"}},
            {"dark_colors": {"unlisted": "#ffffff"}}, {"ticker": ["   "]},
            {"greetings": "a line"}, {"greetings": ["x"] * 41}, {"member_signup": "self"},
        ):
            with self.subTest(invalid=invalid):
                response = self.client.patch(self.url, {"name": "Demo", **invalid}, format="json")
                self.assertEqual(response.status_code, 400)
        self.assertFalse(GymBranding.objects.exists())


class MembershipPolicyTests(APITestCase):
    url = "/api/config/membership-policy/"
    defaults = {
        "self_signup_enabled": True,
        "allow_unpaid_feature_access": True,
        "plans_included_in_membership": True,
        "member_chooses_trainer": True,
    }

    @classmethod
    def setUpTestData(cls):
        cls.admin = User.objects.create(username="boss", national_id="0012345670", role=User.Role.ADMIN)

    def test_only_admins_can_read_or_update_membership_policy(self):
        change = {"allow_unpaid_feature_access": False}
        self.assertEqual(self.client.get(self.url).status_code, 401)
        self.assertEqual(self.client.patch(self.url, change, format="json").status_code, 401)
        for index, role in enumerate((User.Role.MEMBER, User.Role.TRAINER, User.Role.ACCOUNTING)):
            with self.subTest(role=role):
                actor = User.objects.create(username=role, national_id=f"001234567{index + 1}", role=role)
                self.client.force_authenticate(actor)
                self.assertEqual(self.client.get(self.url).status_code, 403)
                self.assertEqual(self.client.patch(self.url, change, format="json").status_code, 403)
        self.assertFalse(GymBranding.objects.exists())

    def test_defaults_are_available_to_admins_before_the_singleton_is_saved(self):
        self.client.force_authenticate(self.admin)
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, self.defaults)
        self.assertFalse(GymBranding.objects.exists())

    def test_invalid_changes_leave_policy_untouched(self):
        self.client.force_authenticate(self.admin)
        GymBranding.objects.create(pk=1)
        for invalid in (
            {"allow_unpaid_feature_access": None},
            {"member_chooses_trainer": "unknown"},
            {"member_signup": "staff"},
        ):
            with self.subTest(invalid=invalid):
                response = self.client.patch(self.url, {"self_signup_enabled": False, **invalid}, format="json")
                self.assertEqual(response.status_code, 400)
        self.assertEqual(self.client.get(self.url).data, self.defaults)

    def test_partial_policy_writes_preserve_each_other_branding_and_chat(self):
        self.client.force_authenticate(self.admin)
        second_admin = User.objects.create(username="other-boss", national_id="0012345679", role=User.Role.ADMIN)
        other_client = APIClient()
        other_client.force_authenticate(second_admin)
        self.assertEqual(other_client.get(self.url).data, self.defaults)

        branding = {"name": "Demo Club"}
        chat_media = {"chat_media_max_size_mb": 39, "chat_media_retention_days": None}
        self.assertEqual(self.client.patch("/api/config/branding/", branding, format="json").status_code, 200)
        self.assertEqual(other_client.patch("/api/config/chat-media/", chat_media, format="json").status_code, 200)

        first_change = {"self_signup_enabled": False, "member_chooses_trainer": False}
        response = self.client.patch(self.url, first_change, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, {**self.defaults, **first_change})
        second_change = {"allow_unpaid_feature_access": False, "plans_included_in_membership": False}
        response = other_client.patch(self.url, second_change, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, {**first_change, **second_change})
        self.assertEqual(self.client.get(self.url).data, {**first_change, **second_change})
        self.assertEqual(GymBranding.objects.count(), 1)

        self.client.force_authenticate(None)
        public = self.client.get("/api/config/").data
        self.assertIs(public["self_signup_enabled"], False)
        self.assertIs(public["member_chooses_trainer"], False)
        self.assertIs(public["plans_included_in_membership"], False)
        self.assertEqual(public["member_signup"], "staff")
        self.assertEqual(public["branding"], branding)
        self.assertEqual(public["chat_media"], chat_media)


class PlanSuggestionTests(APITestCase):
    settings_url = "/api/config/plan-suggestions/"
    suggestion_url = "/api/plan-suggestions/"
    api_key = "sk-test-gym-draft-credentials"

    @classmethod
    def setUpTestData(cls):
        cls.move = Move.objects.create(name="Treadmill walk", difficulty=Move.Difficulty.BEGINNER)
        cls.food = Food.objects.create(name="Cooked lentils", unit=Food.Unit.GRAM)
        cls.admin = User.objects.create(
            username="admin", national_id="0000000001", role=User.Role.ADMIN,
        )
        cls.trainer = User.objects.create(
            username="trainer", national_id="0000000002", role=User.Role.TRAINER,
        )
        cls.accountant = User.objects.create(
            username="accountant", national_id="0000000003", role=User.Role.ACCOUNTING,
        )
        cls.member = User.objects.create(
            username="member", national_id="0000000004", email="member@example.com",
            phone_number="09120000000", first_name="Private", last_name="Name",
            role=User.Role.MEMBER, trainer=cls.trainer, height_cm=170,
            date_of_birth=date(1995, 1, 1),
        )
        cls.other_member = User.objects.create(
            username="unassigned", national_id="0000000005", role=User.Role.MEMBER,
        )
        cls.inactive_trainer = User.objects.create(
            username="inactive_trainer", national_id="0000000006",
            role=User.Role.TRAINER, is_active=False,
        )

    def setUp(self):
        cache.clear()

    def configure(self, api_key, provider=None):
        self.client.force_authenticate(self.admin)
        patch_data = {"api_key": api_key}
        if provider is not None:
            patch_data["provider"] = provider
        response = self.client.patch(self.settings_url, patch_data, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data, {"configured": True, "provider": provider or "openai"})

    def request_suggestion(self, member=None, plan_type="workout", **options):
        return self.client.post(
            self.suggestion_url,
            {"member_id": (member or self.member).pk, "plan_type": plan_type, **options},
            format="json",
        )

    def workout_draft(self):
        exercise = {"move": self.move.pk, "sets": 1, "reps": None, "duration_seconds": 180}
        return {
            "name": "Suggested workout", "goal": "", "description": "Review this draft.",
            "warmup_exercises": [exercise],
            "days": [{"name": "Day one", "exercises": [{**exercise, "rest_seconds": 90}]}],
            "daily_exercises": [],
        }

    def allowed_foods_draft(self):
        return {
            "name": "Suggested diet", "goal": "", "description": "Review this draft.",
            "allowed_foods": [{"food": self.food.pk, "amount": None, "unit": Food.Unit.GRAM}],
        }

    @patch("apps.branding.plan_suggestions.suggest_plan")
    def test_api_key_is_write_only_and_can_be_replaced_and_removed(self, suggest_plan):
        suggest_plan.return_value = self.workout_draft()
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.get(self.settings_url).data, {"configured": False, "provider": "openai"})

        self.configure(self.api_key)
        initial_ciphertext = PlanSuggestionSettings.objects.get().encrypted_api_key
        self.assertTrue(initial_ciphertext)
        self.assertNotEqual(initial_ciphertext, self.api_key)
        self.assertEqual(self.client.get(self.settings_url).data, {"configured": True, "provider": "openai"})
        self.assertNotContains(self.client.get("/api/config/"), self.api_key)

        replacement = "sk-test-replacement-key"
        self.configure(replacement)
        saved = PlanSuggestionSettings.objects.get().encrypted_api_key
        self.assertTrue(saved)
        self.assertNotEqual(saved, initial_ciphertext)
        self.assertNotEqual(saved, replacement)

        self.client.force_authenticate(self.trainer)
        self.assertEqual(self.client.get(self.suggestion_url).data, {"configured": True, "provider": "openai"})
        self.assertEqual(self.request_suggestion().status_code, 200)
        self.assertEqual(suggest_plan.call_args.kwargs["api_key"], replacement)

        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.delete(self.settings_url).data, {"configured": False, "provider": "openai"})
        self.assertEqual(self.client.get(self.settings_url).data, {"configured": False, "provider": "openai"})

        self.client.force_authenticate(self.trainer)
        self.assertEqual(self.client.get(self.suggestion_url).data, {"configured": False, "provider": "openai"})
        disabled = self.request_suggestion()
        self.assertEqual(disabled.status_code, 409)
        self.assertEqual(disabled.data["code"], "suggestions_disabled")
        suggest_plan.assert_called_once()

    def test_blank_or_malformed_key_does_not_change_the_saved_credential(self):
        self.configure(self.api_key)
        initial_ciphertext = PlanSuggestionSettings.objects.get().encrypted_api_key
        for api_key in ("", "sk- test-key", "sk-test-key\nother"):
            with self.subTest(api_key=api_key):
                response = self.client.patch(self.settings_url, {"api_key": api_key}, format="json")
                self.assertEqual(response.status_code, 400)
        self.assertEqual(PlanSuggestionSettings.objects.get().encrypted_api_key, initial_ciphertext)

    @patch("apps.plan_suggestions.post_json")
    @patch("apps.anthropic_plan_provider.post_json")
    @patch("apps.gemini_plan_provider.post_json")
    def test_selected_provider_gets_only_its_credential_and_the_same_draft_context(self, gemini, anthropic, openai):
        draft = json.dumps(self.workout_draft())
        openai.return_value = {
            "status": "completed",
            "output": [{"type": "message", "role": "assistant", "content": [{"type": "output_text", "text": draft}]}],
        }
        anthropic.return_value = {"stop_reason": "end_turn", "content": [{"type": "text", "text": draft}]}
        gemini.return_value = {"candidates": [{"finishReason": "STOP", "content": {"parts": [{"text": draft}]}}]}
        providers = (
            ("openai", openai, "https://api.openai.com/v1/responses", "Authorization"),
            ("anthropic", anthropic, "https://api.anthropic.com/v1/messages", "x-api-key"),
            ("gemini", gemini, "https://generativelanguage.googleapis.com/", "x-goog-api-key"),
        )
        prior_keys = []
        contexts = []
        for provider, transport, endpoint, auth_header in providers:
            with self.subTest(provider=provider):
                api_key = f"test-key-{provider}"
                self.configure(api_key, provider)
                status_response = self.client.get(self.settings_url)
                self.assertEqual(status_response.json(), {"configured": True, "provider": provider})
                self.assertNotContains(status_response, api_key)
                self.client.force_authenticate(self.trainer)

                response = self.request_suggestion(expected_provider=provider)

                self.assertEqual(response.status_code, 200, response.data)
                self.assertEqual(response.data["suggestion"]["days"], self.workout_draft()["days"])
                transport.assert_called_once()
                url, payload, headers = transport.call_args.args
                self.assertTrue(url.startswith(endpoint))
                self.assertEqual(headers[auth_header], f"Bearer {api_key}" if provider == "openai" else api_key)
                for prior_key in prior_keys:
                    self.assertNotIn(prior_key, str(headers))
                prior_keys.append(api_key)
                if provider == "openai":
                    context = payload["input"]
                elif provider == "anthropic":
                    context = payload["messages"][0]["content"]
                else:
                    context = payload["contents"][0]["parts"][0]["text"]
                contexts.append(json.loads(context))
                self.assertNotIn(api_key, context)
        self.assertEqual([openai.call_count, anthropic.call_count, gemini.call_count], [1, 1, 1])
        self.assertEqual(contexts, [contexts[0]] * 3)
        self.assertEqual(contexts[0]["measurements"], {"height_cm": 170})

    @patch("apps.branding.plan_suggestions.suggest_plan")
    def test_switch_requires_a_key_and_stale_consent_cannot_send_member_data(self, suggest_plan):
        self.configure(self.api_key)
        original = PlanSuggestionSettings.objects.get()
        for invalid in ({"provider": "gemini"}, {"provider": "custom", "api_key": "some-key"}):
            with self.subTest(invalid=invalid):
                response = self.client.patch(self.settings_url, invalid, format="json")
                self.assertEqual(response.status_code, 400)
        original.refresh_from_db(fields=["provider"])
        self.assertEqual(original.provider, "openai")
        self.assertEqual(PlanSuggestionSettings.objects.get().encrypted_api_key, original.encrypted_api_key)

        self.configure("gemini-replacement-key", "gemini")
        self.client.force_authenticate(self.trainer)
        for request_args in ({"expected_provider": "openai"}, {}):
            response = self.request_suggestion(**request_args)
            self.assertEqual(response.status_code, 409)
            self.assertEqual(response.data["code"], "provider_changed")
        suggest_plan.assert_not_called()

    @patch("apps.branding.plan_suggestions.suggest_plan")
    def test_only_admins_manage_the_key_and_only_active_trainers_generate(self, suggest_plan):
        self.configure(self.api_key)
        for user, denied in (
            (None, 401), (self.member, 403), (self.accountant, 403),
            (self.trainer, 403), (self.inactive_trainer, 403),
        ):
            with self.subTest(settings_user=user):
                self.client.force_authenticate(user)
                self.assertEqual(self.client.get(self.settings_url).status_code, denied)
                response = self.client.patch(self.settings_url, {"api_key": "sk-test-other"}, format="json")
                self.assertEqual(response.status_code, denied)
                self.assertEqual(self.client.delete(self.settings_url).status_code, denied)

        for user, denied in (
            (None, 401), (self.member, 403), (self.accountant, 403),
            (self.admin, 403), (self.inactive_trainer, 403),
        ):
            with self.subTest(suggestion_user=user):
                self.client.force_authenticate(user)
                self.assertEqual(self.client.get(self.suggestion_url).status_code, denied)
                self.assertEqual(self.request_suggestion().status_code, denied)
        suggest_plan.assert_not_called()

    @patch("apps.branding.plan_suggestions.suggest_plan")
    def test_trainers_cannot_send_members_outside_their_scope(self, suggest_plan):
        self.configure(self.api_key)
        self.client.force_authenticate(self.trainer)
        self.assertEqual(self.request_suggestion(self.other_member).status_code, 404)
        self.assertEqual(self.request_suggestion(self.admin).status_code, 404)
        suggest_plan.assert_not_called()

    @patch("apps.branding.plan_suggestions.suggest_plan")
    def test_trainer_cannot_override_the_member_information_sent(self, suggest_plan):
        self.configure(self.api_key)
        self.client.force_authenticate(self.trainer)
        response = self.request_suggestion(measurements={"weight_kg": 100})
        self.assertEqual(response.status_code, 400)
        suggest_plan.assert_not_called()

    @patch("apps.branding.plan_suggestions.suggest_plan")
    def test_provider_errors_have_actionable_statuses(self, suggest_plan):
        self.configure(self.api_key)
        self.client.force_authenticate(self.trainer)
        for code, expected_status in (("provider_timeout", 504), ("provider_auth", 502)):
            with self.subTest(code=code):
                suggest_plan.side_effect = PlanSuggestionError("Could not request a draft.", code=code)
                response = self.request_suggestion()
                self.assertEqual(response.status_code, expected_status)
                self.assertEqual(response.data["code"], code)
        self.assertFalse(WorkoutPlan.objects.exists())

    @patch("apps.branding.plan_suggestions.suggest_plan")
    def test_suggestion_uses_only_latest_measurements_and_coded_conditions(self, suggest_plan):
        suggest_plan.return_value = self.allowed_foods_draft()
        BodyMeasurement.objects.create(
            user=self.member, recorded_at=date(2025, 12, 1), weight_kg=72, waist_cm=83, chest_cm=90,
        )
        BodyMeasurement.objects.create(
            user=self.member, recorded_at=date(2025, 12, 2), weight_kg=71, arm_cm=30,
        )
        HealthCondition.objects.create(
            user=self.member, condition=HealthCondition.Condition.KNEE_PAIN, notes="Private clinician note",
        )
        HealthCondition.objects.create(
            user=self.member, condition=HealthCondition.Condition.OTHER, description="Private write-in",
        )
        HealthCondition.objects.create(
            user=self.member, condition=HealthCondition.Condition.OTHER, description="Another private write-in",
        )
        HealthCondition.objects.create(user=self.member, condition="unknown_legacy_condition")
        self.configure(self.api_key)
        self.client.force_authenticate(self.trainer)

        response = self.request_suggestion(plan_type="diet", diet_kind="allowed")

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.json(), {
            "name": "Suggested diet", "goal": "", "description": "Review this draft.",
            "suggestion": {"allowed_foods": self.allowed_foods_draft()["allowed_foods"]},
            "catalog": {str(self.food.pk): {"name": self.food.name, "unit": self.food.unit}},
        })
        suggest_plan.assert_called_once()
        payload = suggest_plan.call_args.kwargs
        self.assertEqual(set(payload), {
            "api_key", "provider", "plan_type", "measurements", "health_conditions", "recent_plans", "catalog",
        })
        self.assertEqual(payload["api_key"], self.api_key)
        self.assertEqual(payload["provider"], "openai")
        self.assertEqual(payload["plan_type"], "allowed_foods")
        self.assertEqual(payload["measurements"], {
            "height_cm": 170, "weight_kg": 71, "waist_cm": 83, "chest_cm": 90, "arm_cm": 30,
        })
        self.assertCountEqual(payload["health_conditions"], ["knee_pain", "other"])
        self.assertEqual(payload["recent_plans"], [])
        self.assertEqual(payload["catalog"], [{
            "id": self.food.pk, "name": self.food.name, "alias": "", "category": "",
            "unit": self.food.unit, "serving_size": 100,
        }])
        self.assertFalse(WorkoutPlan.objects.exists())
        self.assertFalse(DietPlan.objects.exists())

    @patch("apps.branding.plan_suggestions.suggest_plan")
    def test_workout_history_is_scoped_recent_distinct_and_imports_as_workout_days(self, suggest_plan):
        goals = (
            WorkoutPlan.Goal.FAT_LOSS, WorkoutPlan.Goal.STRENGTH,
            WorkoutPlan.Goal.ENDURANCE, WorkoutPlan.Goal.GENERAL_FITNESS,
        )
        plans = []
        for day_count, goal in enumerate(goals, start=1):
            plan = WorkoutPlan.objects.create(name="Private member plan", description="Private notes", goal=goal)
            for index in range(day_count):
                day = WorkoutDay.objects.create(plan=plan, name="Private day", order=index)
                WorkoutDayExercise.objects.create(day=day, move=self.move, sets=2, reps=8, notes="Private cue")
            WorkoutAssignment.objects.create(plan=plan, user=self.member)
            plans.append(plan)
        WorkoutAssignment.objects.create(plan=plans[1], user=self.member)
        unrelated = WorkoutPlan.objects.create(name="Other member plan", goal=WorkoutPlan.Goal.MUSCLE_GAIN)
        WorkoutAssignment.objects.create(plan=unrelated, user=self.other_member)
        self.configure(self.api_key)
        self.client.force_authenticate(self.trainer)
        suggest_plan.return_value = self.workout_draft()

        response = self.request_suggestion()

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(WorkoutPlan.objects.count(), 5)
        payload = suggest_plan.call_args.kwargs
        history = payload["recent_plans"]
        self.assertEqual([entry["goal"] for entry in history], [goals[1], goals[3], goals[2]])
        self.assertEqual([entry["training_day_count"] for entry in history], [2, 4, 3])
        self.assertEqual(history[0]["days"][0]["exercises"][0]["move"], self.move.pk)
        self.assertEqual(history[0]["days"][0]["exercises"][0]["sets"], 2)
        self.assertNotIn("Private", str(history))
        self.assertEqual([entry["id"] for entry in payload["catalog"]], [self.move.pk])

        data = response.json()
        workout = self.client.post("/api/workout-plans/", {
            "name": data["name"], "goal": data["goal"], "description": data["description"],
            "suggestion": data["suggestion"],
        }, format="json")

        self.assertEqual(workout.status_code, 201, workout.data)
        saved = WorkoutPlan.objects.get(pk=workout.data["id"])
        self.assertEqual(saved.warmup_exercises.get().move_id, self.move.pk)
        self.assertEqual(saved.days.get().exercises.get().duration_seconds, 180)
        self.assertFalse(saved.assignments.exists())

    @patch("apps.branding.plan_suggestions.suggest_plan")
    def test_weekly_diet_suggestion_uses_diet_history_and_imports_food_amounts(self, suggest_plan):
        previous = DietPlan.objects.create(name="Member-specific title", kind=DietPlan.Kind.ALLOWED)
        AllowedFood.objects.create(plan=previous, food=self.food, amount=150, notes="Member-specific notes")
        DietAssignment.objects.create(plan=previous, user=self.member)
        self.configure(self.api_key)
        self.client.force_authenticate(self.trainer)
        suggest_plan.return_value = {
            "name": "Suggested diet", "goal": "general_health", "description": "Weekly plan",
            "days": [
                {"day_of_week": day, "meals": [{
                    "name": "Lunch", "time": "12:30", "items": [
                        {"food": self.food.pk, "amount": 125, "unit": self.food.unit},
                    ],
                }]}
                for day in DietDay.Weekday.values
            ],
        }

        response = self.request_suggestion(plan_type="diet")

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(suggest_plan.call_args.kwargs["recent_plans"], [{
            "kind": DietPlan.Kind.ALLOWED, "goal": "", "allowed_foods": [
                {"food": self.food.pk, "unit": self.food.unit, "amount": 150},
            ],
        }])
        data = response.json()
        diet = self.client.post("/api/diet-plans/", {
            "name": data["name"], "goal": data["goal"], "description": data["description"],
            "kind": "weekly", "suggestion": data["suggestion"],
        }, format="json")

        self.assertEqual(diet.status_code, 201, diet.data)
        saved = DietPlan.objects.get(pk=diet.data["id"])
        self.assertEqual(saved.days.count(), 7)
        self.assertEqual(Meal.objects.filter(day__plan=saved).count(), 7)
        self.assertEqual(DietItem.objects.filter(meal__day__plan=saved, food=self.food, amount=125).count(), 7)
        self.assertFalse(saved.assignments.exists())

    @patch("apps.branding.plan_suggestions.suggest_plan")
    def test_empty_catalog_and_invalid_provider_ids_are_rejected(self, suggest_plan):
        self.configure(self.api_key)
        self.client.force_authenticate(self.trainer)
        Food.objects.all().delete()

        empty = self.request_suggestion(plan_type="diet")

        self.assertEqual(empty.status_code, 409)
        self.assertEqual(empty.data["code"], "catalog_empty")
        suggest_plan.assert_not_called()

        draft = self.workout_draft()
        draft["days"][0]["exercises"][0]["move"] = self.move.pk + 1000
        suggest_plan.return_value = draft
        invalid = self.request_suggestion()

        self.assertEqual(invalid.status_code, 502)
        self.assertEqual(invalid.data["code"], "invalid_suggestion")
        self.assertFalse(WorkoutPlan.objects.exists())


class BackupDownloadTests(APITestCase):
    url = "/api/config/backups/"
    database_name = "gym-db-20261124-120000.dump"
    full_name = "gym-full-20261124-100000.tar.gz"

    def setUp(self):
        self.directory = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(override_settings(BACKUP_DIR=self.directory, BACKUP_ACCEL_REDIRECT=None))
        self.admin = get_user_model().objects.create(username="backupadmin", national_id="0012345678", role="admin")
        (self.directory / self.database_name).write_bytes(b"latest database")
        (self.directory / self.full_name).write_bytes(b"server archive")

    def issue(self, kind="database"):
        self.client.force_authenticate(self.admin)
        response = self.client.post(f"{self.url}{kind}/download-ticket/")
        self.assertEqual(response.status_code, 200, response.data)
        self.client.force_authenticate(None)
        return response.data["ticket"]

    def redeem(self, token, kind="database"):
        return self.client.post(
            f"{self.url}{kind}/download/",
            urlencode({"ticket": token}),
            content_type="application/x-www-form-urlencoded",
        )

    def test_only_admins_can_list_or_request_backups(self):
        self.assertEqual(self.client.get(self.url).status_code, 401)
        self.assertEqual(self.client.get(f"{self.url}database/download/").status_code, 401)
        self.assertEqual(self.client.post(f"{self.url}database/download-ticket/").status_code, 401)
        for i, role in enumerate(("member", "trainer", "accounting"), start=1):
            with self.subTest(role=role):
                user = get_user_model().objects.create(username=role, national_id=str(i), role=role)
                self.client.force_authenticate(user)
                self.assertEqual(self.client.get(self.url).status_code, 403)
                self.assertEqual(self.client.get(f"{self.url}database/download/").status_code, 403)
                self.assertEqual(self.client.post(f"{self.url}database/download-ticket/").status_code, 403)
        self.assertFalse(BackupDownloadTicket.objects.exists())

    def test_list_selects_latest_completed_backup_by_creation_stamp(self):
        (self.directory / "gym-db-20261123-230000.dump").write_bytes(b"older snapshot")
        (self.directory / "gym-db-20261125-120000.dump.part").write_bytes(b"part")
        (self.directory / "gym-db-20261126-120000.dump").mkdir()
        (self.directory / "gym-db-20261127-120000.dump").touch()
        (self.directory / "gym-db-20261232-180000.dump").write_bytes(b"invalid date")
        self.client.force_authenticate(self.admin)
        response = self.client.get(self.url)
        self.assertEqual(response["Cache-Control"], "private, no-store")
        self.assertEqual(response.json(), {
            "database": {"name": self.database_name, "size_bytes": 15, "created_at": "2026-11-24T12:00:00Z"},
            "full": {"name": self.full_name, "size_bytes": 14, "created_at": "2026-11-24T10:00:00Z"},
        })

    def test_symlinks_are_not_backups(self):
        link = self.directory / "gym-db-20261125-120000.dump"
        try:
            link.symlink_to(self.directory / self.full_name)
        except OSError:
            self.skipTest("Creating symlinks is unavailable")
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.get(self.url).data["database"]["name"], self.database_name)

    def test_ticket_streams_the_selected_file_once(self):
        token = self.issue()
        (self.directory / "gym-db-20261125-120000.dump").write_bytes(b"newer snapshot")
        self.assertEqual(self.redeem(token, kind="full").status_code, 403)
        response = self.redeem(token)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Disposition"], f'attachment; filename="{self.database_name}"')
        self.assertEqual(response["Cache-Control"], "private, no-store")
        self.assertEqual(b"".join(response.streaming_content), b"latest database")
        self.assertEqual(self.redeem(token).status_code, 401)

    def test_tickets_expire_and_are_revoked_when_admin_is_deactivated(self):
        token = self.issue()
        BackupDownloadTicket.objects.update(expires_at=timezone.now() - timedelta(seconds=1))
        self.assertEqual(self.redeem(token).status_code, 401)
        token = self.issue()
        self.assertEqual(BackupDownloadTicket.objects.count(), 1)
        get_user_model().objects.filter(pk=self.admin.pk).update(is_active=False)
        self.assertEqual(self.redeem(token).status_code, 401)

    @override_settings(BACKUP_ACCEL_REDIRECT="/internal/gym-backups/")
    def test_production_offloads_to_private_nginx_location(self):
        response = self.redeem(self.issue("full"), kind="full")
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.streaming)
        self.assertEqual(response["X-Accel-Redirect"], f"/internal/gym-backups/{self.full_name}")
        self.assertEqual(response["Content-Disposition"], f'attachment; filename="{self.full_name}"')
        self.assertEqual(response["Cache-Control"], "private, no-store")


class SystemResourcesTests(SimpleTestCase):
    def test_recommendation_checks_exact_resource_thresholds(self):
        limit = system_resources.LOW_DISK_BYTES
        cases = (
            ((1000, 151), (2 * limit, limit), "healthy", False, False),
            ((1000, 150), (2 * limit, limit), "upgrade_recommended", True, False),
            ((1000, 200), (2 * limit, limit - 1), "upgrade_recommended", False, True),
            (None, (2 * limit, limit), "unknown", False, False),
            (None, (2 * limit, limit - 1), "upgrade_recommended", False, True),
            (None, None, "unknown", False, False),
        )
        for memory, disk, status, memory_high, storage_low in cases:
            with self.subTest(memory=memory, disk=disk):
                with (
                    patch.object(system_resources, "_read_memory", return_value=memory),
                    patch.object(system_resources, "_read_storage", return_value=disk),
                ):
                    result = system_resources.get_system_resources()
                self.assertEqual(result["status"], status)
                self.assertEqual(result["memory_high"], memory_high)
                self.assertEqual(result["storage_low"], storage_low)

    @override_settings(DATA_DIR="/gym-persistent-data")
    def test_reads_disk_from_the_gym_volume(self):
        with patch.object(
            system_resources.shutil, "disk_usage", return_value=SimpleNamespace(total=100, free=40),
        ) as disk_usage:
            self.assertEqual(system_resources._read_storage(), (100, 40))
            disk_usage.assert_called_once_with("/gym-persistent-data")

    def test_linux_memory_accounts_for_ancestor_limit_and_reclaimable_cache(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            host = root / "meminfo"
            host.write_text("MemTotal: 16777216 kB\nMemAvailable: 8388608 kB\n", encoding="ascii")
            memberships = root / "memberships"
            memberships.write_text("0::/parent/child\n", encoding="ascii")
            cgroups = root / "cgroups"
            parent = cgroups / "parent"
            child = parent / "child"
            child.mkdir(parents=True)
            gibibyte = 1024**3
            for group, limit, usage, cache in (
                (parent, 4 * gibibyte, 4 * gibibyte, gibibyte // 2),
                (child, 2 * gibibyte, gibibyte, 0),
            ):
                (group / "memory.max").write_text(str(limit), encoding="ascii")
                (group / "memory.current").write_text(str(usage), encoding="ascii")
                (group / "memory.stat").write_text(f"inactive_file {cache}\n", encoding="ascii")
            with patch.multiple(
                system_resources, LINUX_MEMINFO=host, LINUX_CGROUPS=memberships, LINUX_CGROUP_ROOT=cgroups,
            ):
                self.assertEqual(system_resources._linux_memory(), (2 * gibibyte, gibibyte // 2))

    def test_linux_v1_memory_ignores_an_unlimited_group(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            memberships = root / "memberships"
            memberships.write_text("5:memory:/docker\n", encoding="ascii")
            group = root / "memory" / "docker"
            group.mkdir(parents=True)
            limit = group / "memory.limit_in_bytes"
            limit.write_text(str(2**63 - 4096), encoding="ascii")
            with patch.multiple(system_resources, LINUX_CGROUPS=memberships, LINUX_CGROUP_ROOT=root):
                self.assertEqual(list(system_resources._cgroup_memory_readings()), [])
                limit.write_text("1000", encoding="ascii")
                (group / "memory.usage_in_bytes").write_text("950", encoding="ascii")
                (group / "memory.stat").write_text("total_inactive_file 100\n", encoding="ascii")
                self.assertEqual(list(system_resources._cgroup_memory_readings()), [(1000, 150)])


class SystemResourcesPermissionsTests(APITestCase):
    def test_only_admins_can_read_server_resource_status(self):
        url = "/api/config/system-resources/"
        self.assertEqual(self.client.get(url).status_code, 401)
        for index, role in enumerate(("member", "trainer", "accounting", "admin"), 1):
            with self.subTest(role=role):
                user = get_user_model().objects.create(username=role, national_id=str(index), role=role)
                self.client.force_authenticate(user)
                with (
                    patch.object(system_resources, "_read_memory", return_value=(100, 40)),
                    patch.object(system_resources, "_read_storage", return_value=(10 * 1024**3, 5 * 1024**3)),
                ):
                    response = self.client.get(url)
                self.assertEqual(response.status_code, 200 if role == "admin" else 403)
                if role == "admin":
                    self.assertEqual(response["Cache-Control"], "private, no-store")
                    self.assertEqual(response.data["memory"], {
                        "total_bytes": 100, "available_bytes": 40, "used_percent": 60.0,
                    })
                    self.assertEqual(response.data["disk"]["free_bytes"], 5 * 1024**3)

from datetime import timedelta

from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.branding.models import GymBranding
from apps.diet.models import DietAssignment, DietPlan
from apps.supplements.models import SupplementAssignment, SupplementPlan
from apps.workouts.models import WorkoutAssignment, WorkoutDay, WorkoutPlan, WorkoutSession


PLAN_TYPES = (
    ("workout", WorkoutPlan, WorkoutAssignment, "days"),
    ("diet", DietPlan, DietAssignment, "allowed_foods"),
    ("supplement", SupplementPlan, SupplementAssignment, "items"),
)
QUOTE = {"price_amount": "120.50", "price_currency": "IRR"}


class AssignmentAccessTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        today = timezone.localdate()
        cls.admin = User.objects.create(username="admin", national_id="0000000001", role=User.Role.ADMIN)
        cls.accountant = User.objects.create(
            username="desk", national_id="0000000002", role=User.Role.ACCOUNTING
        )
        cls.trainer = User.objects.create(
            username="coach", national_id="0000000003", role=User.Role.TRAINER
        )
        cls.member = User.objects.create(
            username="member", national_id="0000000004", role=User.Role.MEMBER,
            trainer=cls.trainer, membership_end_date=today,
        )
        cls.other_member = User.objects.create(
            username="other", national_id="0000000005", role=User.Role.MEMBER, membership_end_date=today
        )
        cls.policy = GymBranding.objects.create(pk=1, plans_included_in_membership=False)

    def _plan_list(self, kind, member=None):
        self.client.force_authenticate(member or self.member)
        response = self.client.get(f"/api/my-{kind}-plans/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        return {row["id"]: row for row in response.data["results"]}

    def _set_included(self, included):
        GymBranding.objects.filter(pk=self.policy.pk).update(plans_included_in_membership=included)

    def test_paid_and_unpaid_assignments_have_independent_access_in_every_plan_list(self):
        for kind, plan_model, assignment_model, content_field in PLAN_TYPES:
            with self.subTest(kind=kind):
                plan = plan_model.objects.create(name="Plan", description="Private instructions")
                legacy = assignment_model.objects.create(plan=plan, user=self.member)
                self.client.force_authenticate(self.trainer)
                created = self.client.post(f"/api/{kind}-plans/{plan.pk}/assign/", {
                    "user": self.member.pk, **QUOTE,
                })
                self.assertEqual(created.status_code, status.HTTP_201_CREATED)
                assignment_url = f"/api/{kind}-assignments/{created.data['id']}/"
                rows = self._plan_list(kind)
                completed = rows[legacy.pk]
                self.assertEqual(completed["status"], "completed")
                self.assertEqual(completed["access_status"], "plan_price_pending")
                current = rows[created.data["id"]]
                self.assertEqual(current["status"], "active")
                self.assertEqual(current["access_status"], "plan_payment_required")
                self.assertEqual((current["price_amount"], current["price_currency"]), ("120.50", "IRR"))
                for row in rows.values():
                    self.assertEqual(set(row["plan_detail"]), {"id", "name"})
                    self.assertNotIn("active_day", row)
                self.assertEqual(self._plan_list(kind, self.other_member), {})

                self.client.force_authenticate(self.accountant)
                paid = self.client.post(assignment_url + "record-payment/")
                self.assertEqual(paid.status_code, status.HTTP_200_OK)
                self.assertEqual(paid.data["paid_by"], self.accountant.pk)
                self.assertIsNotNone(paid.data["paid_at"])
                self.client.force_authenticate(self.admin)
                repeated = self.client.post(assignment_url + "record-payment/")
                self.assertEqual(repeated.status_code, status.HTTP_200_OK)
                self.assertEqual(repeated.data["paid_at"], paid.data["paid_at"])
                self.assertEqual(repeated.data["paid_by"], self.accountant.pk)
                rows = self._plan_list(kind)
                self.assertEqual(rows[legacy.pk]["access_status"], "plan_price_pending")
                self.assertIn(content_field, rows[current["id"]]["plan_detail"])

                self._set_included(True)
                rows = self._plan_list(kind)
                self.assertEqual(rows[legacy.pk]["access_status"], "available")
                self.assertIn(content_field, rows[legacy.pk]["plan_detail"])
                self._set_included(False)
                self.assertEqual(self._plan_list(kind)[current["id"]]["access_status"], "available")
                self.assertEqual(User.objects.get(pk=self.member.pk).membership_end_date, timezone.localdate())

    def test_quote_validation_and_staff_permissions(self):
        for kind, plan_model, assignment_model, _ in PLAN_TYPES:
            with self.subTest(kind=kind):
                plan = plan_model.objects.create(name="Plan")
                assignment = assignment_model.objects.create(plan=plan, user=self.member)
                assign = f"/api/{kind}-plans/{plan.pk}/assign/"
                collection = f"/api/{kind}-assignments/"
                existing = f"{collection}{assignment.pk}/"
                payment = existing + "record-payment/"

                self.client.force_authenticate(self.trainer)
                for invalid in (
                    {}, {"price_amount": "15"}, {**QUOTE, "price_amount": "0"},
                    {**QUOTE, "price_amount": "-10.00"}, {**QUOTE, "price_amount": "1.001"},
                    {**QUOTE, "price_currency": "irr"}, {**QUOTE, "price_currency": "US1"},
                    {**QUOTE, "paid_by": self.admin.pk},
                ):
                    response = self.client.post(assign, {"user": self.member.pk, **invalid})
                    self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST, invalid)
                    assignment.refresh_from_db()
                    self.assertEqual(assignment.status, assignment.Status.ACTIVE)
                    self.assertEqual(assignment_model.objects.count(), 1)

                outside_scope = assignment_model.objects.create(plan=plan, user=self.other_member)
                self.assertEqual(self.client.patch(f"{collection}{outside_scope.pk}/", QUOTE).status_code, 404)
                self.assertEqual(self.client.post(assign, {"user": self.other_member.pk, **QUOTE}).status_code, 400)
                self.assertEqual(self.client.post(payment).status_code, 403)
                self.assertEqual(self.client.patch(existing, {"paid_at": timezone.now().isoformat()}).status_code, 400)

                self.client.force_authenticate(self.accountant)
                self.assertEqual(self.client.patch(existing, QUOTE).status_code, 403)
                self.assertEqual(self.client.post(payment).status_code, 400)
                self.assertEqual(self.client.post(assign, {"user": self.member.pk, **QUOTE}).status_code, 403)
                self.assertEqual(self.client.post(collection, {"user": self.member.pk, **QUOTE}).status_code, 405)

                self.client.force_authenticate(self.trainer)
                self.assertEqual(self.client.patch(existing, QUOTE).status_code, 200)
                self.assertEqual(self._plan_list(kind)[assignment.pk]["access_status"], "plan_payment_required")
                self.assertEqual(self.client.post(payment).status_code, 403)

                self.client.force_authenticate(self.admin)
                self.assertEqual(self.client.post(payment).status_code, 200)
                self.assertEqual(self.client.patch(existing, {**QUOTE, "price_amount": "52"}).status_code, 400)
                assignment.refresh_from_db()
                self.assertEqual(assignment.paid_by_id, self.admin.pk)
                self.assertEqual(str(assignment.price_amount), QUOTE["price_amount"])

    def test_retirement_keeps_paid_history(self):
        for kind, plan_model, assignment_model, content_field in PLAN_TYPES:
            with self.subTest(kind=kind):
                plan = plan_model.objects.create(name="Plan")
                assignment = assignment_model.objects.create(plan=plan, user=self.member, **QUOTE)
                template = f"/api/{kind}-plans/{plan.pk}/"
                record = f"/api/{kind}-assignments/{assignment.pk}/"
                self.client.force_authenticate(self.admin)
                paid = self.client.post(record + "record-payment/")
                self.assertEqual(self.client.delete(template).status_code, 204)
                self.assertEqual(self.client.get(template).status_code, 404)
                self.assertEqual(self.client.post(template + "assign/", {"user": self.member.pk, **QUOTE}).status_code, 404)
                self.assertEqual(self.client.patch(record, {"status": "active"}).status_code, 400)
                self.assertEqual(self.client.delete(record).status_code, 204)
                kept = self.client.get(record)
                self.assertIs(kept.data["plan_retired"], True)
                self.assertEqual(kept.data["status"], "completed")
                for field in ("price_amount", "price_currency", "paid_at", "paid_by"):
                    self.assertEqual(kept.data[field], paid.data[field])
                self.assertIn(content_field, self._plan_list(kind)[assignment.pk]["plan_detail"])

    def test_workout_detail_finish_and_session_history_recheck_access(self):
        plan = WorkoutPlan.objects.create(name="Plan")
        first = WorkoutDay.objects.create(plan=plan, name="Day one", order=1)
        second = WorkoutDay.objects.create(plan=plan, name="Day two", order=2)
        assignment = WorkoutAssignment.objects.create(plan=plan, user=self.member, current_day=first, **QUOTE)
        detail = f"/api/my-workout-plans/{assignment.pk}/"
        finish = detail + "finish-day/"
        payment = f"/api/workout-assignments/{assignment.pk}/record-payment/"

        self.client.force_authenticate(self.other_member)
        self.assertEqual(self.client.get(detail).status_code, 404)
        self.assertEqual(self.client.post(finish).status_code, 404)

        self.client.force_authenticate(self.member)
        for response in (self.client.get(detail), self.client.post(finish)):
            self.assertEqual(response.status_code, 402)
            self.assertEqual(response.data["code"], "plan_payment_required")
            self.assertNotIn("active_day", response.data)
        assignment.refresh_from_db()
        self.assertEqual(assignment.current_day, first)
        self.assertFalse(WorkoutSession.objects.exists())

        self._set_included(True)
        completed = self.client.post(finish, {"moves_done": 2, "moves_total": 3})
        self.assertEqual(completed.status_code, 200)
        self.assertEqual(completed.data["active_day"]["id"], second.pk)
        self.assertEqual(completed.data["session"]["day_name"], first.name)
        self._set_included(False)
        self._assert_session_history("", "", "plan_payment_required")

        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.post(payment).status_code, 200)
        self.client.force_authenticate(self.member)
        self.assertEqual(self.client.get(detail).data["active_day"]["id"], second.pk)
        self._assert_session_history(plan.name, first.name, "available")

        self.member.membership_end_date = timezone.localdate() - timedelta(days=1)
        self.member.save(update_fields=["membership_end_date"])
        denied = self.client.post(finish)
        self.assertEqual((denied.status_code, denied.data["code"]), (402, "membership_payment_required"))
        self.assertEqual(WorkoutSession.objects.count(), 1)
        assignment.refresh_from_db()
        self.assertEqual(assignment.current_day, second)
        self._assert_session_history("", "", "membership_payment_required")

        self.client.force_authenticate(self.accountant)
        self.assertEqual(self.client.post(f"/api/users/{self.member.pk}/extend-membership/").status_code, 200)
        self.member.refresh_from_db()
        self.client.force_authenticate(self.member)
        self._assert_session_history(plan.name, first.name, "available")

        orphan = WorkoutSession.objects.get()
        orphan.assignment = None
        orphan.save(update_fields=["assignment"])
        self._assert_session_history("", "", None)

    def _assert_session_history(self, plan_name, day_name, access_status):
        response = self.client.get("/api/my-workout-sessions/")
        session, = response.data["results"]
        self.assertEqual((session["plan_name"], session["day_name"]), (plan_name, day_name))
        self.assertEqual((session["moves_done"], session["moves_total"]), (2, 3))
        self.assertEqual(session["access_status"], access_status)

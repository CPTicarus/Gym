from django.db import transaction
from django.db.models import prefetch_related_objects
from django.utils.functional import cached_property
from django_filters import FilterSet, NumberFilter
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework import generics, mixins, permissions, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import APIException
from rest_framework.generics import get_object_or_404
from rest_framework.response import Response

from apps.accounts.permissions import (
    IsAdminOrAccounting,
    IsStaff,
    IsTrainerOrAdmin,
    MemberAccessAllowed,
    MembershipPaymentRequired,
    visible_members,
)
from apps.branding.models import GymBranding
from apps.plan_assignment_fees import AssignmentFeeSerializer, record_assignment_payment


class AssignableMemberField(serializers.PrimaryKeyRelatedField):
    def get_queryset(self):
        request = self.context.get("request")
        return visible_members(request.user if request else None)


class PlanAssignmentFilterSet(FilterSet):
    # Filter by ID without enumerating accounts in the filter form or
    # validating the ID against members outside the viewer's scope.
    user = NumberFilter(field_name="user_id")


class PlanAssignmentFilterBackend(DjangoFilterBackend):
    filterset_base = PlanAssignmentFilterSet


class StaffPlanAssignmentSerializer(AssignmentFeeSerializer):
    plan_retired = serializers.BooleanField(source="plan.is_retired", read_only=True)

    def validate(self, attrs):
        attrs = super().validate(attrs)
        if (
            attrs.get("status") == self.Meta.model.Status.ACTIVE
            and self.instance.plan.is_retired
        ):
            raise serializers.ValidationError({"status": "This plan has been retired."})
        return attrs


class StaffPlanAssignmentViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    filter_backends = [PlanAssignmentFilterBackend]
    filterset_fields = ["plan", "user", "status"]
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_queryset(self):
        queryset = super().get_queryset()
        if self.request.user.is_trainer:
            return queryset.filter(user__in=visible_members(self.request.user))
        return queryset

    def get_permissions(self):
        if self.action == "record_payment":
            return [IsAdminOrAccounting()]
        if self.request.method in ("PATCH", "DELETE"):
            return [IsTrainerOrAdmin()]
        return [IsStaff()]

    def _lock_assignment(self):
        assignment = self.get_object()
        get_object_or_404(type(assignment.plan).objects.select_for_update(), pk=assignment.plan_id)
        get_object_or_404(
            visible_members(self.request.user).select_for_update(), pk=assignment.user_id
        )
        return get_object_or_404(
            self.get_queryset().select_for_update(of=("self",)), pk=assignment.pk
        )

    @transaction.atomic
    def update(self, request, *args, **kwargs):
        assignment = self._lock_assignment()
        serializer = self.get_serializer(assignment, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        self.perform_update(serializer)
        return Response(serializer.data)

    @transaction.atomic
    def destroy(self, request, *args, **kwargs):
        assignment = self._lock_assignment()
        if assignment.paid_at is None:
            self.perform_destroy(assignment)
        elif assignment.status != assignment.Status.COMPLETED:
            assignment.status = assignment.Status.COMPLETED
            assignment.save(update_fields=["status"])
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=["post"], url_path="record-payment")
    def record_payment(self, request, pk=None):
        assignment = record_assignment_payment(self.get_object(), request.user)
        return Response(self.get_serializer(assignment).data)


@transaction.atomic
def create_plan_assignment(plan, serializer, staff):
    # Serialize intake with retirement of this template and changes to the
    # member's other assignments. Validate the quote before saving anything.
    plan = get_object_or_404(
        type(plan).objects.select_for_update(), pk=plan.pk, retired_at__isnull=True
    )
    serializer.is_valid(raise_exception=True)
    member = get_object_or_404(
        visible_members(staff).select_for_update(), pk=serializer.validated_data["user"].pk
    )
    model = serializer.Meta.model
    replaced = None
    if serializer.validated_data.get("status", model.Status.ACTIVE) == model.Status.ACTIVE:
        replaced = model.objects.filter(user=member, status=model.Status.ACTIVE).select_related(
            "plan"
        ).first()

    serializer.save(plan=plan, user=member, assigned_by=staff)
    return {**serializer.data, "previous_plan_archived": replaced.plan.name if replaced else None}


AVAILABLE = "available"
MEMBERSHIP_PAYMENT_REQUIRED = MembershipPaymentRequired.default_code
PLAN_PAYMENT_REQUIRED = "plan_payment_required"
PLAN_PRICE_PENDING = "plan_price_pending"


class PlanContentPaymentRequired(APIException):
    status_code = status.HTTP_402_PAYMENT_REQUIRED

    def __init__(self, summary):
        membership_due = summary["access_status"] == MEMBERSHIP_PAYMENT_REQUIRED
        self.detail = {
            **summary,
            "code": MEMBERSHIP_PAYMENT_REQUIRED if membership_due else PLAN_PAYMENT_REQUIRED,
            "detail": (
                MembershipPaymentRequired.default_detail
                if membership_due
                else "This assignment requires a recorded plan payment."
            ),
        }


class PlanAccess:
    def __init__(self, member):
        self.membership_active = member.is_membership_active

    @cached_property
    def plans_included(self):
        return GymBranding.current().plans_included_in_membership

    def status(self, assignment):
        if not self.membership_active:
            return MEMBERSHIP_PAYMENT_REQUIRED
        if self.plans_included or assignment.paid_at is not None:
            return AVAILABLE
        if assignment.price_amount is None:
            return PLAN_PRICE_PENDING
        return PLAN_PAYMENT_REQUIRED

    def require_content(self, assignment):
        access_status = self.status(assignment)
        if access_status != AVAILABLE:
            raise PlanContentPaymentRequired(assignment_summary(assignment, access_status))


def assignment_summary(assignment, access_status):
    return {
        "id": assignment.pk,
        "status": assignment.status,
        "assigned_at": serializers.DateTimeField().to_representation(assignment.assigned_at),
        "plan_detail": {"id": assignment.plan_id, "name": assignment.plan.name},
        "access_status": access_status,
        "price_amount": format(assignment.price_amount, "f") if assignment.price_amount is not None else None,
        "price_currency": assignment.price_currency,
    }


class PlanAssignmentSerializer(AssignmentFeeSerializer):
    def to_representation(self, assignment):
        plan_access = self.context.get("plan_access")
        if plan_access is None:
            return super().to_representation(assignment)

        access_status = plan_access.status(assignment)
        if access_status != AVAILABLE:
            return assignment_summary(assignment, access_status)

        data = super().to_representation(assignment)
        data["access_status"] = access_status
        data.pop("paid_at")
        data.pop("paid_by")
        return data


class MemberPlanViewMixin:
    permission_classes = [permissions.IsAuthenticated, MemberAccessAllowed]
    plan_prefetch = ()

    @cached_property
    def plan_access(self):
        return PlanAccess(self.request.user)

    def get_queryset(self):
        return super().get_queryset().filter(user=self.request.user)

    def get_serializer_context(self):
        return {**super().get_serializer_context(), "plan_access": self.plan_access}

    def prefetch_plan_content(self, assignments):
        available = [
            assignment for assignment in assignments if self.plan_access.status(assignment) == AVAILABLE
        ]
        prefetch_related_objects(available, *self.plan_prefetch)


class MemberPlanListView(MemberPlanViewMixin, generics.ListAPIView):
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ["status"]

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        page = self.paginate_queryset(queryset)
        assignments = page if page is not None else list(queryset)
        self.prefetch_plan_content(assignments)
        data = self.get_serializer(assignments, many=True).data
        return self.get_paginated_response(data) if page is not None else Response(data)

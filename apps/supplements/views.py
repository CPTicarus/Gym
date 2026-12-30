from django.db import transaction
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.filters import SearchFilter
from rest_framework.generics import get_object_or_404
from rest_framework.response import Response

from apps.accounts.permissions import IsTrainerOrAdmin
from apps.plan_assignment_fees import RetirablePlanViewMixin
from apps.plan_assignments import MemberPlanListView, StaffPlanAssignmentViewSet, create_plan_assignment
from apps.plan_copy import copy_name

from .models import SupplementAssignment, SupplementItem, SupplementPlan
from .serializers import (
    SupplementAssignmentListSerializer,
    SupplementAssignmentSerializer,
    SupplementItemSerializer,
    SupplementPlanListSerializer,
    SupplementPlanSerializer,
)


class SupplementPlanViewSet(RetirablePlanViewMixin, viewsets.ModelViewSet):
    """
    Trainer/admin-only management of supplement protocols. Members never
    hit this directly — they read their own via /api/my-supplement-plans/.

      GET/POST         /api/supplement-plans/
      GET/PATCH/DELETE /api/supplement-plans/{id}/
      POST             /api/supplement-plans/{id}/assign/      {"user": <member_id>}
      POST             /api/supplement-plans/{id}/duplicate/   {"name": "..."} (optional)
    """

    queryset = SupplementPlan.objects.all().select_related("created_by").prefetch_related("items")
    permission_classes = [IsTrainerOrAdmin]
    filter_backends = [DjangoFilterBackend, SearchFilter]
    filterset_fields = ["goal"]
    # Searching item names too, since "who is on creatine?" is a more
    # natural question here than the protocol's own title.
    search_fields = ["name", "description", "items__name"]

    def get_serializer_class(self):
        return SupplementPlanListSerializer if self.action == "list" else SupplementPlanSerializer

    def get_queryset(self):
        # Searching across a reverse relation multiplies rows; distinct()
        # keeps a protocol from appearing once per matching item.
        return super().get_queryset().distinct()

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)

    @action(detail=True, methods=["post"], url_path="duplicate")
    def duplicate(self, request, pk=None):
        """Copy a protocol and its items into a new one.

        Assignments are deliberately NOT copied: a duplicate exists to be
        varied before anyone gets it, and silently handing the original's
        members an untouched clone is the opposite of that. `created_by`
        becomes whoever pressed the button, since they own the copy.

        Atomic — a half-copied protocol is worse than none, because it
        looks complete.
        """
        source = self.get_object()
        with transaction.atomic():
            copy = SupplementPlan.objects.create(
                name=copy_name(source.name, request.data.get("name")),
                description=source.description,
                goal=source.goal,
                created_by=request.user,
            )
            SupplementItem.objects.bulk_create(
                SupplementItem(
                    plan=copy,
                    name=item.name,
                    dosage=item.dosage,
                    timing=item.timing,
                    frequency=item.frequency,
                    notes=item.notes,
                    order=item.order,
                )
                for item in source.items.all()
            )
        serializer = SupplementPlanSerializer(copy, context=self.get_serializer_context())
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], url_path="assign")
    def assign(self, request, pk=None):
        plan = self.get_object()
        serializer = SupplementAssignmentSerializer(data=request.data, context=self.get_serializer_context())
        data = create_plan_assignment(plan, serializer, request.user)
        return Response(data, status=status.HTTP_201_CREATED)


class SupplementItemViewSet(viewsets.ModelViewSet):
    """Items nested under a protocol:
    /api/supplement-plans/{plan_pk}/items/"""

    serializer_class = SupplementItemSerializer
    permission_classes = [IsTrainerOrAdmin]

    def get_queryset(self):
        return SupplementItem.objects.filter(
            plan_id=self.kwargs["plan_pk"], plan__retired_at__isnull=True
        )

    def perform_create(self, serializer):
        plan = get_object_or_404(SupplementPlan, pk=self.kwargs["plan_pk"], retired_at__isnull=True)
        serializer.save(plan=plan)


class SupplementAssignmentViewSet(StaffPlanAssignmentViewSet):
    """Staff view of who is on which protocol — mirrors the workout and
    diet assignment endpoints.

      GET    /api/supplement-assignments/?plan=3
      GET    /api/supplement-assignments/?user=12
      PATCH  /api/supplement-assignments/{id}/   {"status": "completed"}
      DELETE /api/supplement-assignments/{id}/   unassign
    """

    queryset = SupplementAssignment.objects.all().select_related("plan", "user", "assigned_by")
    serializer_class = SupplementAssignmentListSerializer


class MySupplementPlansView(MemberPlanListView):
    serializer_class = SupplementAssignmentSerializer
    queryset = SupplementAssignment.objects.select_related("plan", "assigned_by")
    plan_prefetch = ("plan__items",)

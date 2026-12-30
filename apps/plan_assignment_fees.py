from collections.abc import Mapping

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.generics import get_object_or_404
from rest_framework.response import Response

from apps.plan_assignment_models import (
    ASSIGNMENT_FEE_FIELDS,
    CURRENCY_CODE_VALIDATOR,
    MIN_PLAN_PRICE,
    PRICE_DECIMAL_PLACES,
    PRICE_MAX_DIGITS,
    validate_assignment_price,
)


class AssignmentFeeSerializer(serializers.ModelSerializer):
    price_amount = serializers.DecimalField(
        max_digits=PRICE_MAX_DIGITS,
        decimal_places=PRICE_DECIMAL_PLACES,
        min_value=MIN_PLAN_PRICE,
        required=False,
        allow_null=True,
    )
    price_currency = serializers.CharField(
        min_length=3,
        max_length=3,
        required=False,
        allow_null=True,
        trim_whitespace=False,
        validators=[CURRENCY_CODE_VALIDATOR],
    )
    paid_at = serializers.DateTimeField(read_only=True)
    paid_by = serializers.PrimaryKeyRelatedField(read_only=True)

    def to_internal_value(self, data):
        if isinstance(data, Mapping):
            payment_fields = {
                name: "Record payment using the assignment payment action."
                for name in ("paid_at", "paid_by")
                if name in data
            }
            if payment_fields:
                raise serializers.ValidationError(payment_fields)
        return super().to_internal_value(data)

    def validate(self, attrs):
        attrs = super().validate(attrs)
        assignment = self.instance
        amount = attrs.get("price_amount", getattr(assignment, "price_amount", None))
        currency = attrs.get("price_currency", getattr(assignment, "price_currency", None))

        if assignment and assignment.paid_at and (
            amount != assignment.price_amount or currency != assignment.price_currency
        ):
            raise serializers.ValidationError({"price_amount": "A paid assignment's price cannot change."})

        try:
            validate_assignment_price(amount, currency, creating=assignment is None)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.message_dict) from exc

        return attrs


@transaction.atomic
def record_assignment_payment(assignment, actor):
    """Record the current quote once, without changing assignment status or membership."""
    if not (actor.is_authenticated and actor.is_active and (actor.is_gym_admin or actor.is_accounting)):
        raise PermissionDenied("Only admins or accounting staff can record assignment payment.")

    assignments = type(assignment).objects
    assignments.filter(pk=assignment.pk, paid_at__isnull=True, price_amount__isnull=False).update(
        paid_at=timezone.now(), paid_by_id=actor.pk
    )
    assignment = get_object_or_404(assignments, pk=assignment.pk)
    if assignment.paid_at is None:
        raise serializers.ValidationError({"price_amount": "Set a price before recording payment."})
    return assignment


class RetirablePlanViewMixin:
    def get_queryset(self):
        return super().get_queryset().filter(retired_at__isnull=True)

    @transaction.atomic
    def destroy(self, request, *args, **kwargs):
        plan = self.get_object()
        plan = get_object_or_404(
            type(plan).objects.select_for_update(), pk=plan.pk, retired_at__isnull=True
        )
        assignments = plan.assignments
        if assignments.exists():
            plan.retired_at = timezone.now()
            plan.save(update_fields=["retired_at"])
            assignment_status = assignments.model.Status
            assignments.filter(status=assignment_status.ACTIVE).update(status=assignment_status.COMPLETED)
        else:
            self.perform_destroy(plan)
        return Response(status=status.HTTP_204_NO_CONTENT)


class AssignmentFeeAdminMixin:
    readonly_fields = ("paid_at", "paid_by")

    def get_readonly_fields(self, request, obj=None):
        fields = super().get_readonly_fields(request, obj)
        if obj:
            fields = (*ASSIGNMENT_FEE_FIELDS, "plan", "user")
            if obj.plan.is_retired:
                fields = (*fields, "status")
        return fields

    def formfield_for_foreignkey(self, db_field, request, **kwargs):
        if db_field.name == "plan":
            kwargs["queryset"] = db_field.remote_field.model.objects.filter(retired_at__isnull=True)
        return super().formfield_for_foreignkey(db_field, request, **kwargs)

    def has_delete_permission(self, request, obj=None):
        return (obj is None or obj.paid_at is None) and super().has_delete_permission(request, obj)

    def save_model(self, request, obj, form, change):
        if not change:
            return super().save_model(request, obj, form, change)
        if form.changed_data:
            obj.save(update_fields=form.changed_data)

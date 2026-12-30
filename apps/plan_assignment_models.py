from decimal import Decimal

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MinValueValidator, RegexValidator
from django.db import models

from apps.branding.models import GymBranding


PRICE_MAX_DIGITS = 14
PRICE_DECIMAL_PLACES = 2
MIN_PLAN_PRICE = Decimal("0.01")
CURRENCY_CODE_VALIDATOR = RegexValidator(
    r"\A[A-Z]{3}\Z", "Enter a three-letter uppercase currency code."
)
ASSIGNMENT_FEE_FIELDS = ("price_amount", "price_currency", "paid_at", "paid_by")


def validate_assignment_price(amount, currency, *, creating):
    if amount is None and (currency is not None or (
        creating and not GymBranding.current().plans_included_in_membership
    )):
        raise ValidationError({"price_amount": "Enter a price for this assignment."})
    if amount is not None and currency is None:
        raise ValidationError({"price_currency": "Enter a currency for this price."})


class RetirablePlan(models.Model):
    retired_at = models.DateTimeField(null=True, editable=False)

    @property
    def is_retired(self):
        return self.retired_at is not None

    class Meta:
        abstract = True


class AssignmentFeeModel(models.Model):
    price_amount = models.DecimalField(
        max_digits=PRICE_MAX_DIGITS,
        decimal_places=PRICE_DECIMAL_PLACES,
        null=True,
        blank=True,
        validators=[MinValueValidator(MIN_PLAN_PRICE)],
    )
    price_currency = models.CharField(
        max_length=3, null=True, blank=True, validators=[CURRENCY_CODE_VALIDATOR]
    )
    paid_at = models.DateTimeField(null=True, editable=False)
    paid_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        related_name="+",
        on_delete=models.SET_NULL,
        null=True,
        editable=False,
    )

    def clean(self):
        super().clean()
        validate_assignment_price(self.price_amount, self.price_currency, creating=self._state.adding)

    class Meta:
        abstract = True
        constraints = [
            models.CheckConstraint(
                condition=(
                    models.Q(price_amount__isnull=True, price_currency__isnull=True)
                    | models.Q(price_amount__gt=0, price_amount__isnull=False, price_currency__isnull=False)
                ),
                name="%(app_label)s_assignment_has_complete_price",
            ),
            models.CheckConstraint(
                condition=models.Q(paid_at__isnull=True) | models.Q(price_amount__isnull=False),
                name="%(app_label)s_assignment_payment_has_price",
            ),
            models.CheckConstraint(
                condition=models.Q(paid_by__isnull=True) | models.Q(paid_at__isnull=False),
                name="%(app_label)s_assignment_payment_has_timestamp",
            ),
        ]

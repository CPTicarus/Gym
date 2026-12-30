from math import isfinite

from django.db import transaction
from rest_framework import serializers

from apps.plan_assignment_fees import ASSIGNMENT_FEE_FIELDS
from apps.plan_assignments import AssignableMemberField, PlanAssignmentSerializer, StaffPlanAssignmentSerializer
from apps.plan_suggestion_fields import SuggestionIntegerField, SuggestionObjectSerializer

from .models import AllowedFood, DietAssignment, DietDay, DietItem, DietPlan, Food, Meal


class FoodSerializer(serializers.ModelSerializer):
    """A library food with its per-serving nutrition. The same shape for
    the library, the builder's food picker and the copy nested inside
    every diet item, because all three need the numbers — the picker to
    preview "200 g = 330 kcal" as the trainer types, the plans to scale
    them."""

    class Meta:
        model = Food
        fields = ["id", "name", "alias", "category", "unit", "serving_size", *Food.NUTRIENT_FIELDS]
        read_only_fields = ["id"]

    def validate_unit(self, value):
        # A plan's amounts are in this unit: "200" is 200 g only while the
        # food is measured in grams. Switching a food that's already in
        # plans to pieces would quietly turn every one of those into 200
        # pieces — so it's refused, and a new food is the way to do it.
        if self.instance and value != self.instance.unit and self.instance.is_in_use():
            raise serializers.ValidationError(
                "This food is used in diet plans, so its unit can't be changed."
            )
        return value


class _FoodFieldsMixin(serializers.Serializer):
    """Shared by both entry serializers below: write with a food id, read
    back the whole food so its nutrition can be scaled to the amount.
    Same pattern as _MoveFieldsMixin in apps/workouts/serializers.py — and
    a Serializer subclass for the same reason (a plain mixin contributes
    no declared fields)."""

    food = serializers.PrimaryKeyRelatedField(queryset=Food.objects.all())
    food_detail = FoodSerializer(source="food", read_only=True)


class DietItemSerializer(_FoodFieldsMixin, serializers.ModelSerializer):
    class Meta:
        model = DietItem
        fields = ["id", "food", "food_detail", "amount", "notes", "order"]
        read_only_fields = ["id"]


class AllowedFoodSerializer(_FoodFieldsMixin, serializers.ModelSerializer):
    class Meta:
        model = AllowedFood
        fields = ["id", "food", "food_detail", "amount", "notes", "order"]
        read_only_fields = ["id"]

    def validate(self, attrs):
        # The (plan, food) constraint, checked here so a repeat comes back
        # as a 400 on `food` rather than an IntegrityError. The plan isn't
        # a field on this serializer (it comes from the URL), hence the
        # view kwargs.
        food = attrs.get("food", getattr(self.instance, "food", None))
        duplicates = AllowedFood.objects.filter(plan_id=self.context["view"].kwargs["plan_pk"], food=food)
        if self.instance is not None:
            duplicates = duplicates.exclude(pk=self.instance.pk)
        if duplicates.exists():
            raise serializers.ValidationError({"food": "This food is already on the list."})
        return attrs


class MealSerializer(serializers.ModelSerializer):
    """Used to create a meal slot (name/time/order) within a day and to
    read it back with its food items nested (items are added via their
    own endpoint)."""

    items = DietItemSerializer(many=True, read_only=True)

    class Meta:
        model = Meal
        fields = ["id", "name", "time", "order", "items"]
        read_only_fields = ["id"]


class DietDaySerializer(serializers.ModelSerializer):
    """One of the plan's 7 fixed days. Read-only — days are auto-created
    with the plan (see DietPlanViewSet.perform_create), never added or
    removed by a trainer; only the meals within a day change."""

    day_of_week_display = serializers.CharField(source="get_day_of_week_display", read_only=True)
    meals = MealSerializer(many=True, read_only=True)

    class Meta:
        model = DietDay
        fields = ["id", "day_of_week", "day_of_week_display", "meals"]
        read_only_fields = fields


class DietPlanListSerializer(serializers.ModelSerializer):
    """Lightweight — for the trainer/admin plan list view."""

    created_by = serializers.StringRelatedField(read_only=True)

    class Meta:
        model = DietPlan
        fields = ["id", "name", "goal", "kind", "created_by", "created_at"]


class _SuggestedAmountField(serializers.FloatField):
    def to_internal_value(self, data):
        if type(data) not in (int, float):
            self.fail("invalid")
        amount = super().to_internal_value(data)
        if not isfinite(amount):
            self.fail("invalid")
        return amount


_AMOUNT_VALIDATORS = DietItem._meta.get_field("amount").validators


class _SuggestedDietItemSerializer(SuggestionObjectSerializer):
    food = SuggestionIntegerField(source="food_id", min_value=1, max_value=2**63 - 1)
    amount = _SuggestedAmountField(validators=_AMOUNT_VALIDATORS)
    unit = serializers.ChoiceField(choices=Food.Unit.values)


class _SuggestedAllowedFoodSerializer(_SuggestedDietItemSerializer):
    amount = _SuggestedAmountField(validators=_AMOUNT_VALIDATORS, required=False, allow_null=True)


class _SuggestedMealSerializer(SuggestionObjectSerializer):
    name = serializers.CharField(max_length=Meal._meta.get_field("name").max_length)
    time = serializers.TimeField(input_formats=["%H:%M"], required=False, allow_null=True)
    items = _SuggestedDietItemSerializer(many=True, min_length=1, max_length=8)


class _SuggestedDietDaySerializer(SuggestionObjectSerializer):
    day_of_week = SuggestionIntegerField(min_value=0, max_value=6)
    meals = _SuggestedMealSerializer(many=True, min_length=1, max_length=6)


class DietSuggestionSerializer(SuggestionObjectSerializer):
    days = _SuggestedDietDaySerializer(many=True, required=False, min_length=7, max_length=7)
    allowed_foods = _SuggestedAllowedFoodSerializer(many=True, required=False, min_length=1, max_length=32)

    @staticmethod
    def validate_foods(suggestion, *, lock=False):
        if "allowed_foods" in suggestion:
            items = suggestion["allowed_foods"]
        else:
            items = [
                item for day in suggestion["days"] for meal in day["meals"] for item in meal["items"]
            ]
        foods = Food.objects.filter(pk__in={item["food_id"] for item in items}).order_by("pk")
        if lock:
            foods = foods.select_for_update()
        units = dict(foods.values_list("pk", "unit"))
        for item in items:
            food_id = item["food_id"]
            if food_id not in units:
                raise serializers.ValidationError("One or more suggested foods are no longer in the library.")
            if units[food_id] != item["unit"]:
                raise serializers.ValidationError("A suggested food's unit does not match the library.")

    def validate(self, attrs):
        kind = self.context.get("kind", DietPlan.Kind.WEEKLY)
        if kind == DietPlan.Kind.ALLOWED:
            if set(attrs) != {"allowed_foods"}:
                raise serializers.ValidationError("An allowed-foods suggestion needs an allowed-foods list.")
            food_ids = [item["food_id"] for item in attrs["allowed_foods"]]
            if len(food_ids) != len(set(food_ids)):
                raise serializers.ValidationError({"allowed_foods": "Each food can only appear once."})
        else:
            if set(attrs) != {"days"}:
                raise serializers.ValidationError("A weekly suggestion needs a list of days.")
            if {day["day_of_week"] for day in attrs["days"]} != set(DietDay.Weekday.values):
                raise serializers.ValidationError({"days": "Provide each day of the week exactly once."})
        self.validate_foods(attrs)
        return attrs


class DietPlanSerializer(serializers.ModelSerializer):
    """Full detail in one response: a weekly plan's 7 days (with their
    meals and items), or an allowed-foods plan's list. Each kind's other
    list simply comes back empty."""

    created_by = serializers.StringRelatedField(read_only=True)
    days = DietDaySerializer(many=True, read_only=True)
    allowed_foods = AllowedFoodSerializer(many=True, read_only=True)
    suggestion = serializers.JSONField(required=False, write_only=True)

    class Meta:
        model = DietPlan
        fields = [
            "id", "name", "description", "goal", "kind", "created_by",
            "days", "allowed_foods", "suggestion", "created_at", "updated_at",
        ]
        read_only_fields = ["id", "created_by", "created_at", "updated_at"]

    def validate_kind(self, value):
        # Chosen once, at creation (see DietPlan's docstring) — the two
        # kinds hold different data, so there's nothing to convert.
        if self.instance is not None and value != self.instance.kind:
            raise serializers.ValidationError("A plan's kind is fixed when it's created.")
        return value

    def validate(self, attrs):
        if "suggestion" in attrs:
            if self.instance is not None:
                raise serializers.ValidationError({"suggestion": "Suggestions can only be used to create plans."})
            suggestion = DietSuggestionSerializer(
                data=attrs["suggestion"], context={"kind": attrs.get("kind", DietPlan.Kind.WEEKLY)},
            )
            if not suggestion.is_valid():
                raise serializers.ValidationError({"suggestion": suggestion.errors})
            attrs["suggestion"] = suggestion.validated_data
        return attrs

    @transaction.atomic
    def create(self, validated_data):
        suggestion = validated_data.pop("suggestion", None)
        if suggestion is None:
            return super().create(validated_data)
        try:
            DietSuggestionSerializer.validate_foods(suggestion, lock=True)
        except serializers.ValidationError as exc:
            raise serializers.ValidationError({"suggestion": exc.detail}) from exc

        plan = super().create(validated_data)
        if plan.kind == DietPlan.Kind.ALLOWED:
            AllowedFood.objects.bulk_create(
                AllowedFood(plan=plan, order=order, food_id=item["food_id"], amount=item.get("amount"))
                for order, item in enumerate(suggestion["allowed_foods"])
            )
            return plan

        items = []
        for day_data in suggestion["days"]:
            day = DietDay.objects.create(plan=plan, day_of_week=day_data["day_of_week"])
            for meal_order, meal_data in enumerate(day_data["meals"]):
                meal = Meal.objects.create(
                    day=day, order=meal_order, name=meal_data["name"], time=meal_data.get("time"),
                )
                items.extend(
                    DietItem(meal=meal, order=order, food_id=item["food_id"], amount=item["amount"])
                    for order, item in enumerate(meal_data["items"])
                )
        DietItem.objects.bulk_create(items)
        return plan


class DietAssignmentListSerializer(StaffPlanAssignmentSerializer):
    """Staff-facing, flat counterpart to the member's nested view — same
    reasoning as WorkoutAssignmentListSerializer."""

    plan_name = serializers.CharField(source="plan.name", read_only=True)
    user_full_name = serializers.SerializerMethodField()
    user_username = serializers.CharField(source="user.username", read_only=True)
    assigned_by = serializers.StringRelatedField(read_only=True)

    class Meta:
        model = DietAssignment
        fields = [
            "id", "plan", "plan_name", "user", "user_full_name", "user_username",
            "assigned_by", "status", "assigned_at", "plan_retired", *ASSIGNMENT_FEE_FIELDS,
        ]
        read_only_fields = ["id", "plan", "user", "assigned_by", "assigned_at"]

    def get_user_full_name(self, obj):
        return obj.user.get_full_name() or obj.user.username


class DietAssignmentSerializer(PlanAssignmentSerializer):
    """Used both to assign a plan (POST {"user": <id>}) and to list a
    member's assigned diet plans in full detail via /api/my-diet-plans/."""

    user = AssignableMemberField()
    assigned_by = serializers.StringRelatedField(read_only=True)
    plan_detail = DietPlanSerializer(source="plan", read_only=True)

    class Meta:
        model = DietAssignment
        fields = ["id", "plan_detail", "user", "assigned_by", "status", "assigned_at", *ASSIGNMENT_FEE_FIELDS]
        read_only_fields = ["id", "assigned_by", "assigned_at", "plan_detail"]

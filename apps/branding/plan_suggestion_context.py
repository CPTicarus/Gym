from itertools import chain, islice
from math import isfinite

from django.db.models import Max

from apps.diet.models import DietPlan, Food
from apps.moves.models import Move
from apps.workouts.models import WorkoutPlan


_HISTORY_SIZE = 3
_CATALOG_SIZE = 300
_EXERCISES_PER_SECTION = 16
_FOODS_PER_MEAL = 12


def _recent_plans(assignments, plans):
    # Rank distinct plans by their latest assignment, even if a template was reassigned.
    plan_ids = list(
        assignments.values("plan_id").annotate(last_assigned=Max("assigned_at"))
        .order_by("-last_assigned", "-plan_id").values_list("plan_id", flat=True)[:_HISTORY_SIZE]
    )
    by_id = plans.in_bulk(plan_ids)
    return [by_id[plan_id] for plan_id in plan_ids if plan_id in by_id]


def _set_targets(targets):
    if isinstance(targets, list) and all(type(value) is int and value > 0 for value in targets):
        return targets[:_EXERCISES_PER_SECTION]
    return None


def _workout_history(member):
    def exercises(rows):
        entries = []
        for row in islice(rows, _EXERCISES_PER_SECTION):
            superset = row.superset if getattr(row, "superset_id", None) else None
            entries.append({
                "move": row.move_id,
                "sets": superset.sets if superset else row.sets,
                "reps": row.reps,
                "duration_seconds": row.duration_seconds,
                "rest_seconds": superset.rest_seconds if superset else getattr(row, "rest_seconds", None),
                "reps_per_set": _set_targets(row.reps_per_set),
                "seconds_per_set": _set_targets(row.seconds_per_set),
            })
        return entries

    plans = WorkoutPlan.objects.only("goal").prefetch_related(
        "warmup_exercises", "days__exercises__superset", "daily_exercises",
    )
    history = []
    for plan in _recent_plans(member.workout_assignments, plans):
        days = list(plan.days.all())
        history.append({
            "goal": plan.goal if plan.goal in WorkoutPlan.Goal.values else "",
            "training_day_count": len(days),
            "warmup_exercises": exercises(plan.warmup_exercises.all()),
            "days": [{"exercises": exercises(day.exercises.all())} for day in days[:14]],
            "daily_exercises": exercises(plan.daily_exercises.all()),
        })
    return history


def _diet_history(member):
    def foods(rows, limit):
        return [
            {
                "food": row.food_id,
                "amount": row.amount if row.amount is not None and isfinite(row.amount) else None,
                "unit": row.food.unit,
            }
            for row in islice(rows, limit)
            if row.food.unit in Food.Unit.values
        ]

    plans = DietPlan.objects.only("goal", "kind").prefetch_related(
        "days__meals__items__food", "allowed_foods__food",
    )
    history = []
    for plan in _recent_plans(member.diet_assignments, plans):
        record = {
            "goal": plan.goal if plan.goal in DietPlan.Goal.values else "",
            "kind": plan.kind,
        }
        if plan.kind == DietPlan.Kind.WEEKLY:
            record["days"] = [
                {
                    "day_of_week": day.day_of_week,
                    "meals": [
                        {"items": foods(meal.items.all(), _FOODS_PER_MEAL)}
                        for meal in islice(day.meals.all(), 8)
                    ],
                }
                for day in plan.days.all()
            ]
        elif plan.kind == DietPlan.Kind.ALLOWED:
            record["allowed_foods"] = foods(plan.allowed_foods.all(), 48)
        else:
            continue
        history.append(record)
    return history


def catalog_ids(plan, plan_type):
    """Catalog references shared by the safe history shape and generated plan shape."""
    if plan_type == "workout":
        return (
            row["move"] for row in chain(
                plan.get("warmup_exercises", []),
                chain.from_iterable(day["exercises"] for day in plan.get("days", [])),
                plan.get("daily_exercises", []),
            )
        )

    return (
        row["food"] for row in chain(
            (row for day in plan.get("days", []) for meal in day["meals"] for row in meal["items"]),
            plan.get("allowed_foods", []),
        )
    )


def suggestion_context(member, plan_type):
    if plan_type == "workout":
        history = _workout_history(member)
        library = Move.objects.values("id", "name", "alias", "category", "difficulty")
    else:
        history = _diet_history(member)
        library = Food.objects.filter(unit__in=Food.Unit.values).values(
            "id", "name", "alias", "category", "unit", "serving_size",
        )

    # Favor the latest plans' familiar items before filling with catalog alternatives.
    recent_ids = list(dict.fromkeys(item for plan in history for item in catalog_ids(plan, plan_type)))[:_CATALOG_SIZE]
    familiar = {item["id"]: item for item in library.filter(pk__in=recent_ids)}
    catalog = [familiar[item_id] for item_id in recent_ids if item_id in familiar]
    remaining = _CATALOG_SIZE - len(catalog)
    if remaining:
        catalog.extend(library.exclude(pk__in=familiar).order_by("pk")[:remaining])
    for item in catalog:
        serving_size = item.get("serving_size")
        if serving_size is not None and (not isfinite(serving_size) or serving_size <= 0):
            item.pop("serving_size")
    return history, catalog

import { WEEKDAY_LABELS } from "../../constants/weekdays.js";
import { formatAmount } from "../../utils/nutrition.js";
import ExerciseDetail from "./ExerciseDetail.jsx";

function ExerciseGroup({ title, exercises, catalog }) {
  if (!exercises.length) return null;

  return (
    <div className="space-y-1">
      <p className="font-semibold" dir="auto">{title}</p>
      <ul className="list-disc ps-4">
        {exercises.map((exercise, index) => (
          <li key={index}>
            <bdi>{catalog[exercise.move].name}</bdi>{" "}
            <ExerciseDetail exercise={exercise} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function FoodList({ items, catalog }) {
  return (
    <ul className="list-disc ps-4">
      {items.map((item, index) => (
        <li key={index}>
          <bdi>{catalog[item.food].name}</bdi>
          {item.amount != null && <span className="muted"> — {formatAmount(item.amount, item.unit)}</span>}
        </li>
      ))}
    </ul>
  );
}

export default function PlanSuggestionContent({ draft, planType }) {
  const { suggestion, catalog } = draft;

  if (planType === "workout") {
    return (
      <div className="space-y-3 text-sm">
        <ExerciseGroup title="گرم کردن" exercises={suggestion.warmup_exercises} catalog={catalog} />
        {suggestion.days.map((day, index) => (
          <ExerciseGroup key={index} title={day.name} exercises={day.exercises} catalog={catalog} />
        ))}
        <ExerciseGroup title="سرد کردن" exercises={suggestion.daily_exercises} catalog={catalog} />
      </div>
    );
  }

  if (suggestion.allowed_foods) {
    return <div className="text-sm"><FoodList items={suggestion.allowed_foods} catalog={catalog} /></div>;
  }

  return (
    <div className="space-y-3 text-sm">
      {[...suggestion.days].sort((a, b) => a.day_of_week - b.day_of_week).map((day) => (
        <div key={day.day_of_week} className="space-y-1">
          <p className="font-semibold">{WEEKDAY_LABELS[day.day_of_week]}</p>
          {day.meals.map((meal, index) => (
            <div key={index} className="ps-3">
              <p>
                <bdi>{meal.name}</bdi>
                {meal.time && <span className="muted"> <bdi dir="ltr">{meal.time}</bdi></span>}
              </p>
              <FoodList items={meal.items} catalog={catalog} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

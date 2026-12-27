import { useId, useState } from "react";

import type { PlanDocument } from "../types/diet-plan";
import { optionLabel } from "../utils/plan";
import DayPicker from "./DayPicker";

import "../styles/plan-sections.css";
import "./DietPlan.css";

export default function DietPlan({ plan }: { plan: PlanDocument }) {
  const baseId = useId();
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [selectedIndex, setDayIndex] = useState(0);
  const dayIndex = selectedIndex < plan.days.length ? selectedIndex : 0;
  const day = plan.days[dayIndex];

  if (day === undefined) {
    return null;
  }

  function selectDay(index: number) {
    setDayIndex(index);
    setExpanded(new Set());
  }

  function toggleCategory(key: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  return (
    <div className="plan-sections diet-plan">
      <DayPicker days={plan.days.map((item) => item.day)} value={dayIndex} onChange={selectDay} />
      {day.meals.map((meal, mealIndex) => (
        <section key={meal.meal} className="plan-sections-meal">
          <h2>{meal.meal}</h2>
          {meal.categories.map((category, categoryIndex) => {
            const key = `${meal.meal}|${category.category}`;
            const panelId = `${baseId}-${mealIndex}-${categoryIndex}`;
            const open = expanded.has(key);
            return (
              <section key={category.category}>
                <h3 className="diet-plan-category-heading">
                  <button
                    type="button"
                    className="diet-plan-category"
                    aria-expanded={open}
                    aria-controls={panelId}
                    onClick={() => toggleCategory(key)}
                  >
                    <span>{category.category}</span>
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </button>
                </h3>
                <ul id={panelId} className="diet-plan-category-options" hidden={!open}>
                  {category.options.map((option) => (
                    <li key={`${option.position}-${option.name}`}>{optionLabel(option)}</li>
                  ))}
                </ul>
              </section>
            );
          })}
        </section>
      ))}
    </div>
  );
}

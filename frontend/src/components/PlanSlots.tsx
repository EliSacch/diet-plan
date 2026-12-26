import { t } from "../i18n";
import type { DayOptionsMeal } from "../types/day";
import { optionLabel } from "../utils/plan";

import "./PlanSlots.css";

type PlanSlotsProps = {
  meals: DayOptionsMeal[];
  onSelect: (meal: string, category: string) => void;
};

/** One box per category with what is chosen for it. Selecting a box opens its options. */
export default function PlanSlots({ meals, onSelect }: PlanSlotsProps) {
  return (
    <div className="plan-slots">
      {meals.map(({ meal, categories }) => (
        <section key={meal} className="plan-slots-meal">
          <h2 className="plan-slots-meal-title">{meal}</h2>
          <ul className="plan-slots-list">
            {categories.map(({ category, choices, overridden, needs_review }) => (
              <li key={category}>
                {/* The spaces keep the parts apart in the button's accessible name. */}
                <button
                  type="button"
                  className="plan-slot"
                  aria-haspopup="dialog"
                  onClick={() => onSelect(meal, category)}
                >
                  <span className="plan-slot-text">
                    <span className="plan-slot-label">{category}</span>{" "}
                    {choices.length > 0 ? (
                      <span className="plan-slot-value">{choices.map(optionLabel).join(", ")}</span>
                    ) : (
                      <span className="plan-slot-empty">
                        <span aria-hidden="true">–</span>
                        <span className="plan-slot-hidden">{t("NOT_SELECTED")}</span>
                      </span>
                    )}{" "}
                    {overridden ? (
                      <span className="plan-slot-changed">{t("CHANGED_FOR_THIS_DAY")}</span>
                    ) : null}{" "}
                    {needs_review ? (
                      <span className="plan-slot-review">{t("NOT_IN_CURRENT_DIET")}</span>
                    ) : null}
                  </span>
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
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

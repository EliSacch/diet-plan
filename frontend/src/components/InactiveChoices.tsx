import { useEffect, useId, useRef, useState } from "react";

import { dietPlanErrorMessage } from "../hooks/useActiveDietPlan";
import { useToast } from "../hooks/useToast";
import { useInactiveChoices, useSaveWeeklySlot } from "../hooks/useWeeklyPlan";
import { t } from "../i18n";
import type { InactiveChoices as InactiveChoice } from "../types/weekly-plan";
import { weekdayName } from "../utils/date";
import { optionLabel } from "../utils/plan";
import Button from "./Button";

import "./InactiveChoices.css";

type InactiveSlot = Pick<InactiveChoice, "weekday" | "meal" | "category">;

function slotName({ weekday, meal, category }: InactiveSlot) {
  return `${weekdayName(weekday)} ${meal} ${category}`;
}

function slotKey({ weekday, meal, category }: InactiveSlot) {
  return JSON.stringify([weekday, meal, category]);
}

/** The weekly choices, of any weekday, whose category the current diet doesn't have. */
export default function InactiveChoices() {
  const headingId = useId();
  const inactive = useInactiveChoices();
  const save = useSaveWeeklySlot();
  const showToast = useToast();
  const containerRef = useRef<HTMLDivElement>(null);
  /** The row whose removal just finished, whether it worked or not. */
  const [finishedIndex, setFinishedIndex] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const saving = save.isPending;

  // The button that had the focus is disabled while saving, then goes away with its row. The
  // same position is the next row after a removal, and the same row after a failed one.
  useEffect(() => {
    const container = containerRef.current;
    if (saving || finishedIndex === null || container === null) {
      return;
    }
    const focused = document.activeElement;
    if (focused === document.body || container.contains(focused)) {
      const buttons = container.querySelectorAll("button");
      (buttons[Math.min(finishedIndex, buttons.length - 1)] ?? container).focus();
    }
  }, [saving, finishedIndex]);

  async function remove(item: InactiveSlot, index: number) {
    const { weekday, meal, category } = item;
    setFinishedIndex(null);
    try {
      await save.mutateAsync({ weekday, meal, category, choices: [] });
      // Not a toast: a dropped category often has a row for every weekday, and on a phone the
      // toasts would cover the next buttons.
      setAnnouncement(t("WEEKLY_CHOICE_REMOVED").replace("{choice}", slotName(item)));
    } catch (error) {
      showToast({ message: dietPlanErrorMessage(error), variant: "error" });
    }
    setFinishedIndex(index);
  }

  const items = inactive.data ?? [];
  const failed = inactive.isError && inactive.data === undefined;

  return (
    <div ref={containerRef} className="inactive-choices" tabIndex={-1}>
      {items.length > 0 || failed ? (
        <section aria-labelledby={headingId}>
          <h2 id={headingId}>{t("NO_LONGER_IN_DIET")}</h2>
          {failed ? (
            <p role="alert">{dietPlanErrorMessage(inactive.error)}</p>
          ) : (
            <>
              <p className="inactive-choices-hint">{t("NO_LONGER_IN_DIET_HINT")}</p>
              <ul>
                {items.map((item, index) => (
                  <li key={slotKey(item)}>
                    <div className="inactive-choice-text">
                      <p className="inactive-choice-label">
                        {weekdayName(item.weekday)} · {item.meal} · {item.category}
                      </p>
                      <p>{item.choices.map(optionLabel).join(", ")}</p>
                    </div>
                    <Button
                      variant="secondary"
                      loading={saving && slotKey(save.variables) === slotKey(item)}
                      disabled={saving}
                      aria-label={`${t("REMOVE")} ${slotName(item)}`}
                      onClick={() => void remove(item, index)}
                    >
                      {t("REMOVE")}
                    </Button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      ) : null}
      <p role="status" className="inactive-choices-status">
        {announcement}
      </p>
    </div>
  );
}

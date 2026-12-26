import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { dietPlanErrorMessage } from "../hooks/useActiveDietPlan";
import { useToast } from "../hooks/useToast";
import { useInactiveChoices, useSaveWeeklySlot } from "../hooks/useWeeklyPlan";
import { t } from "../i18n";
import type { InactiveChoices as InactiveChoice } from "../types/weekly-plan";
import { weekdayName } from "../utils/date";
import { prefersReducedMotion } from "../utils/motion";
import { optionLabel } from "../utils/plan";
import Button from "./Button";

import "./InactiveChoices.css";

const LEAVE_MS = 220;

type InactiveSlot = Pick<InactiveChoice, "weekday" | "meal" | "category">;

function slotName({ weekday, meal, category }: InactiveSlot) {
  return `${weekdayName(weekday)} ${meal} ${category}`;
}

function slotKey({ weekday, meal, category }: InactiveSlot) {
  return JSON.stringify([weekday, meal, category]);
}

/** Fades an element out while the content below it moves up. The margin closes its gap. */
function collapse(element: Element, margin: { marginTop: string } | { marginBottom: string }) {
  const { height } = getComputedStyle(element);
  return element.animate(
    [
      { height, opacity: 1, overflow: "hidden" },
      { opacity: 0, offset: 0.6 },
      { ...margin, height: "0px", opacity: 0, overflow: "hidden" },
    ],
    {
      duration: prefersReducedMotion() ? 0 : LEAVE_MS,
      easing: "ease-out",
      // Holds the end state until React removes the element.
      fill: "forwards",
    },
  );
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
  /** Kept from the click until its row has animated out, because the list drops it earlier. */
  const [removing, setRemoving] = useState<{ item: InactiveChoice; index: number } | null>(null);
  const saving = save.isPending;

  const items = inactive.data ?? [];
  const failed = inactive.isError && inactive.data === undefined;
  const removingKey = removing === null ? null : slotKey(removing.item);
  const leaving = removing !== null && items.every((item) => slotKey(item) !== removingKey);
  const rows = leaving
    ? [...items.slice(0, removing.index), removing.item, ...items.slice(removing.index)]
    : items;
  const lastOne = items.length === 0;

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!leaving || container === null) {
      return;
    }
    // The last row takes the heading with it.
    const animation = lastOne
      ? collapse(container, { marginTop: "calc(-1 * var(--spacing-lg))" })
      : collapse(container.querySelector("li[inert]")!, {
          marginBottom: "calc(-1 * var(--spacing-md))",
        });
    animation.onfinish = () => setRemoving(null);
    return () => animation.cancel();
  }, [leaving, removingKey, lastOne]);

  // The button that had the focus is disabled while saving, then goes away with its row. The
  // same position is the next row after a removal, and the same row after a failed one.
  useEffect(() => {
    const container = containerRef.current;
    if (saving || finishedIndex === null || container === null) {
      return;
    }
    const focused = document.activeElement;
    if (focused === document.body || container.contains(focused)) {
      const buttons = container.querySelectorAll<HTMLElement>("li:not([inert]) button");
      (buttons[Math.min(finishedIndex, buttons.length - 1)] ?? container).focus();
    }
  }, [saving, finishedIndex]);

  async function remove(item: InactiveChoice, index: number) {
    const { weekday, meal, category } = item;
    setFinishedIndex(null);
    setRemoving({ item, index });
    try {
      await save.mutateAsync({ weekday, meal, category, choices: [] });
      // Not a toast: a dropped category often has a row for every weekday, and on a phone the
      // toasts would cover the next buttons.
      setAnnouncement(t("WEEKLY_CHOICE_REMOVED").replace("{choice}", slotName(item)));
    } catch (error) {
      setRemoving(null);
      showToast({ message: dietPlanErrorMessage(error), variant: "error" });
    }
    setFinishedIndex(index);
  }

  return (
    <div ref={containerRef} className="inactive-choices" tabIndex={-1}>
      {rows.length > 0 || failed ? (
        <section aria-labelledby={headingId}>
          <h2 id={headingId}>{t("NO_LONGER_IN_DIET")}</h2>
          {failed ? (
            <p role="alert">{dietPlanErrorMessage(inactive.error)}</p>
          ) : (
            <>
              <p className="inactive-choices-hint">{t("NO_LONGER_IN_DIET_HINT")}</p>
              <ul>
                {rows.map((item, index) => (
                  <li key={slotKey(item)} inert={leaving && slotKey(item) === removingKey}>
                    <div className="inactive-choice-text">
                      <p className="inactive-choice-label">
                        {weekdayName(item.weekday)} · {item.meal} · {item.category}
                      </p>
                      <p>{item.choices.map(optionLabel).join(", ")}</p>
                    </div>
                    <Button
                      variant="secondary"
                      loading={(saving || leaving) && slotKey(item) === removingKey}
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

import { useId, useState } from "react";

import { getLocale, t } from "../i18n";
import type { DayOptionsCategory, OptionValues } from "../types/day";
import { addDays, parseIsoDate } from "../utils/date";
import { includesValues, optionLabel, sameValues } from "../utils/plan";
import Button from "./Button";
import ConfirmModal from "./ConfirmModal";
import Drawer from "./Drawer";

import "./CategorySelectDrawer.css";

/** What a save affects: one date, or a weekday (0 for Monday) of the weekly plan. */
export type SelectScope = { date: string } | { weekday: number };

type CategorySelectDrawerProps = {
  meal: string;
  category: DayOptionsCategory;
  scope: SelectScope;
  saving: boolean;
  onSave: (choices: OptionValues[]) => void;
  /** Drops the change for the date. Only offered when the date has one. */
  onUseWeeklyPlan?: () => void;
  onClose: () => void;
};

const A_MONDAY = new Date(2024, 0, 1);

function scopeText(scope: SelectScope) {
  if ("date" in scope) {
    const date = new Intl.DateTimeFormat(getLocale(), {
      weekday: "long",
      day: "numeric",
      month: "long",
    }).format(parseIsoDate(scope.date)!);
    return t("ONLY_FOR_DATE").replace("{date}", date);
  }
  const weekday = new Intl.DateTimeFormat(getLocale(), { weekday: "long" }).format(
    addDays(A_MONDAY, scope.weekday),
  );
  return t("EVERY_WEEKDAY_FROM_TODAY").replace("{weekday}", weekday);
}

/** Every option once. Choices that are not offered any more stay selectable, at the end. */
function selectableOptions(category: DayOptionsCategory, picked: OptionValues[]) {
  const listed: OptionValues[] = [];
  for (const option of [
    ...category.options,
    ...category.custom_options,
    ...category.choices,
    ...picked,
  ]) {
    if (!includesValues(listed, option)) {
      listed.push({ name: option.name, amount: option.amount, unit: option.unit });
    }
  }
  return listed;
}

function sameChoices(a: OptionValues[], b: OptionValues[]) {
  return a.length === b.length && a.every((choice) => includesValues(b, choice));
}

/** Changes one category. Render it only while it is open, so each opening starts fresh. */
export default function CategorySelectDrawer({
  meal,
  category,
  scope,
  saving,
  onSave,
  onUseWeeklyPlan,
  onClose,
}: CategorySelectDrawerProps) {
  const scopeId = useId();
  const groupName = useId();
  const [picked, setPicked] = useState(category.choices);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  // Several choices can be saved from when the category allowed them. Radio buttons can't show
  // that. Set once, so the inputs don't change type while the user is picking.
  const [checkboxes] = useState(category.multi_select || category.choices.length > 1);

  const options = selectableOptions(category, picked);
  const dirty = !sameChoices(picked, category.choices);

  function toggle(option: OptionValues) {
    if (includesValues(picked, option)) {
      setPicked(picked.filter((choice) => !sameValues(choice, option)));
    } else {
      setPicked(category.multi_select ? [...picked, option] : [option]);
    }
  }

  function requestClose() {
    if (dirty) {
      setConfirmingDiscard(true);
    } else {
      onClose();
    }
  }

  return (
    <>
      <Drawer
        open
        title={category.category}
        describedBy={scopeId}
        onClose={requestClose}
        headerExtras={
          <p id={scopeId} className="category-select-scope">
            {meal} · {scopeText(scope)}
          </p>
        }
        closeDisabled={confirmingDiscard}
      >
        <div
          className="category-select-options"
          role={checkboxes ? "group" : "radiogroup"}
          aria-label={category.category}
        >
          {checkboxes ? null : (
            <label className="category-select-option">
              <input
                type="radio"
                name={groupName}
                checked={picked.length === 0}
                disabled={saving}
                onChange={() => setPicked([])}
              />
              <span>{t("NOT_SELECTED")}</span>
            </label>
          )}
          {options.map((option) => (
            <label key={JSON.stringify(option)} className="category-select-option">
              <input
                type={checkboxes ? "checkbox" : "radio"}
                name={groupName}
                checked={includesValues(picked, option)}
                disabled={saving}
                onChange={() => toggle(option)}
              />
              <span>{optionLabel(option)}</span>
            </label>
          ))}
        </div>
        <div className="category-select-actions">
          {category.overridden && onUseWeeklyPlan !== undefined ? (
            <Button variant="secondary" disabled={saving} onClick={onUseWeeklyPlan}>
              {t("USE_WEEKLY_PLAN")}
            </Button>
          ) : null}
          <Button
            loading={saving}
            disabled={!dirty}
            // In the order they are listed, not the order they were ticked.
            onClick={() => onSave(options.filter((option) => includesValues(picked, option)))}
          >
            {saving ? t("SAVING") : t("SAVE")}
          </Button>
        </div>
      </Drawer>
      <ConfirmModal
        open={confirmingDiscard}
        title={t("UNSAVED_CHANGES_TITLE")}
        confirmLabel={t("DISCARD")}
        cancelLabel={t("CANCEL")}
        onConfirm={onClose}
        onCancel={() => setConfirmingDiscard(false)}
      >
        <p>{t("UNSAVED_CHANGES_MESSAGE")}</p>
      </ConfirmModal>
    </>
  );
}

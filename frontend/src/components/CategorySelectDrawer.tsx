import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { getLocale, t } from "../i18n";
import type { CustomOption, CustomOptionInput } from "../types/custom-option";
import type { CustomOptionValues, DayOptionsCategory, OptionValues } from "../types/day";
import { parseIsoDate, weekdayName } from "../utils/date";
import { includesValues, optionLabel, sameValues } from "../utils/plan";
import Button from "./Button";
import ConfirmModal from "./ConfirmModal";
import CustomOptionForm from "./CustomOptionForm";
import Drawer from "./Drawer";
import { PencilIcon, PlusIcon, TrashIcon } from "./OptionIcons";
import PickEditor from "./PickEditor";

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
  /** Rejects when the option can't be added, which keeps the form open. */
  onAddCustomOption: (option: CustomOptionInput) => Promise<CustomOption>;
  onDeleteCustomOption: (id: number) => void;
  /** Saves whether this category allows several choices. Rejects when the save fails. */
  onMultiSelectChange: (enabled: boolean) => Promise<unknown>;
  onClose: () => void;
  /** Called after the panel has finished closing. */
  onClosed?: () => void;
  open?: boolean;
};

/** The form below the options. Only one is open at a time. */
type OpenForm = { type: "add" } | { type: "edit"; target: OptionValues } | null;

function scopeText(scope: SelectScope) {
  if ("date" in scope) {
    const date = new Intl.DateTimeFormat(getLocale(), {
      weekday: "long",
      day: "numeric",
      month: "long",
    }).format(parseIsoDate(scope.date)!);
    return t("ONLY_FOR_DATE").replace("{date}", date);
  }
  return t("EVERY_WEEKDAY_FROM_TODAY").replace("{weekday}", weekdayName(scope.weekday));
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

/** Identifies an option in the list, where each name, amount and unit appears once. */
function optionKey({ name, amount, unit }: OptionValues) {
  return JSON.stringify([name, amount, unit]);
}

function sameChoices(a: OptionValues[], b: OptionValues[]) {
  return a.length === b.length && a.every((choice) => includesValues(b, choice));
}

/** Changes one category. Keep it mounted until it reports closed, so each opening starts fresh. */
export default function CategorySelectDrawer({
  meal,
  category,
  scope,
  saving,
  onSave,
  onUseWeeklyPlan,
  onAddCustomOption,
  onDeleteCustomOption,
  onMultiSelectChange,
  onClose,
  onClosed,
  open = true,
}: CategorySelectDrawerProps) {
  const scopeId = useId();
  const groupName = useId();
  const [picked, setPicked] = useState(category.choices);
  const [form, setForm] = useState<OpenForm>(null);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<CustomOptionValues | null>(null);
  const [savingPreference, setSavingPreference] = useState(false);
  const groupRef = useRef<HTMLDivElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  // Several choices can be saved from when the category allowed them. Radio buttons can't show
  // that.
  const checkboxes = category.multi_select || picked.length > 1;
  const busy = saving || savingPreference;

  const options = selectableOptions(category, picked);
  const dirty = !sameChoices(picked, category.choices);

  async function changeMultiSelect(enabled: boolean) {
    const previous = picked;
    // Turning it off in this opening keeps one pick. Saved extras from an earlier opening stay
    // until the user changes them.
    if (!enabled && picked.length > 1) {
      const kept = options.filter((option) => includesValues(picked, option)).slice(0, 1);
      setPicked(kept);
      setForm((current) =>
        current?.type === "edit" && !includesValues(kept, current.target) ? null : current,
      );
    }
    setSavingPreference(true);
    try {
      await onMultiSelectChange(enabled);
    } catch {
      setPicked(previous);
    } finally {
      setSavingPreference(false);
    }
  }

  function toggle(option: OptionValues) {
    if (includesValues(picked, option)) {
      setPicked(picked.filter((choice) => !sameValues(choice, option)));
    } else {
      setPicked(category.multi_select ? [...picked, option] : [option]);
    }
    // An edit is about a picked option, which may have just been replaced.
    setForm((current) => (current?.type === "edit" ? null : current));
  }

  // The focused form goes away, so focus moves to the option it was about.
  function closeForm(option: OptionValues, update: (current: OptionValues[]) => OptionValues[]) {
    flushSync(() => {
      setPicked(update);
      setForm(null);
    });
    const inputs = groupRef.current?.querySelectorAll("input") ?? [];
    [...inputs].find((input) => input.value === optionKey(option))?.focus();
  }

  function applyEdit(target: OptionValues, edited: OptionValues) {
    closeForm(edited, (current) => {
      const others = current.filter((choice) => !sameValues(choice, target));
      return includesValues(others, edited)
        ? others
        : current.map((choice) => (sameValues(choice, target) ? edited : choice));
    });
  }

  async function add(values: OptionValues) {
    const created = await onAddCustomOption({ meal, category: category.category, ...values });
    closeForm(created, (current) => {
      if (includesValues(current, created)) {
        return current;
      }
      return category.multi_select ? [...current, created] : [created];
    });
  }

  function cancelAdd() {
    flushSync(() => setForm(null));
    addButtonRef.current?.focus();
  }

  function confirmDelete() {
    onDeleteCustomOption((pendingDelete as CustomOptionValues).id);
    // The delete button may go away with its option, so it can't keep the focus.
    flushSync(() => setPendingDelete(null));
    addButtonRef.current?.focus();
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
        open={open}
        title={category.category}
        describedBy={scopeId}
        onClose={requestClose}
        onClosed={onClosed}
        headerExtras={
          <>
            <p id={scopeId} className="category-select-scope">
              {meal} · {scopeText(scope)}
            </p>
            <label className="category-select-multi">
              <span aria-hidden="true">{t("MULTIPLE")}</span>
              <input
                type="checkbox"
                role="switch"
                checked={category.multi_select}
                aria-checked={category.multi_select}
                aria-label={`${t("MULTIPLE")}, ${category.category}`}
                disabled={busy}
                onChange={(event) => void changeMultiSelect(event.target.checked)}
              />
            </label>
          </>
        }
        closeDisabled={confirmingDiscard || pendingDelete !== null}
      >
        <div
          ref={groupRef}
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
                disabled={busy}
                onChange={() => setPicked([])}
              />
              <span>{t("NOT_SELECTED")}</span>
            </label>
          )}
          {options.map((option) => {
            const checked = includesValues(picked, option);
            const custom = category.custom_options.find((entry) => sameValues(entry, option));
            // An amount edited after the upload isn't offered either, but was picked on purpose.
            const outdated = category.needs_review && includesValues(category.current, option);
            return (
              <div key={optionKey(option)} className="category-select-row">
                <label className="category-select-option">
                  <input
                    type={checkboxes ? "checkbox" : "radio"}
                    name={groupName}
                    value={optionKey(option)}
                    checked={checked}
                    disabled={busy}
                    onChange={() => toggle(option)}
                  />
                  <span className="category-select-text">
                    <span>{optionLabel(option)}</span>{" "}
                    {custom === undefined ? null : (
                      <span className="category-select-custom">{t("CUSTOM_OPTION")}</span>
                    )}
                    {outdated ? (
                      <span className="category-select-outdated">{t("NOT_IN_CURRENT_DIET")}</span>
                    ) : null}
                  </span>
                </label>
                {checked ? (
                  <button
                    type="button"
                    className="category-select-icon"
                    aria-label={`${t("EDIT_PICK")} ${optionLabel(option)}`}
                    disabled={busy}
                    onClick={() => setForm({ type: "edit", target: option })}
                  >
                    <PencilIcon />
                  </button>
                ) : null}
                {custom === undefined ? null : (
                  <button
                    type="button"
                    className="category-select-icon category-select-delete"
                    aria-label={`${t("DELETE")} ${optionLabel(option)}`}
                    disabled={busy}
                    onClick={() => setPendingDelete(custom)}
                  >
                    <TrashIcon />
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <div className="category-select-form">
          {form?.type === "edit" ? (
            <PickEditor
              key={optionKey(form.target)}
              pick={form.target}
              onApply={(values) => applyEdit(form.target, { ...form.target, ...values })}
              onCancel={() => closeForm(form.target, (current) => current)}
            />
          ) : null}
          {form?.type === "add" ? (
            <CustomOptionForm onSubmit={add} onCancel={cancelAdd} />
          ) : (
            <button
              ref={addButtonRef}
              type="button"
              className="category-select-add"
              disabled={busy}
              onClick={() => setForm({ type: "add" })}
            >
              <PlusIcon />
              <span>{t("ADD_CUSTOM_OPTION")}</span>
            </button>
          )}
        </div>
        <div className="category-select-actions">
          {category.overridden && onUseWeeklyPlan !== undefined ? (
            <Button variant="secondary" disabled={busy} onClick={onUseWeeklyPlan}>
              {t("USE_WEEKLY_PLAN")}
            </Button>
          ) : null}
          <Button
            loading={saving}
            // A choice from an older diet can be saved as it is, which keeps it and stops flagging
            // it. An open form has its own values, which a save would silently leave out.
            disabled={(!dirty && !category.needs_review) || form !== null}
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
      <ConfirmModal
        open={pendingDelete !== null}
        title={t("DELETE_CUSTOM_OPTION_TITLE")}
        confirmLabel={t("DELETE")}
        cancelLabel={t("CANCEL")}
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      >
        <p>
          <strong>{pendingDelete === null ? "" : optionLabel(pendingDelete)}</strong>
        </p>
        <p>{t("DELETE_CUSTOM_OPTION_MESSAGE")}</p>
      </ConfirmModal>
    </>
  );
}

import { type ReactNode, useEffect, useRef, useState } from "react";

import { dietPlanErrorMessage } from "../hooks/useActiveDietPlan";
import { useSetCategoryPreference } from "../hooks/useCategoryPreferences";
import { useCustomOptionActions } from "../hooks/useCustomOptionActions";
import { useToast } from "../hooks/useToast";
import { t } from "../i18n";
import type { DayOptions, OptionValues } from "../types/day";
import CategorySelectDrawer, { type SelectScope } from "./CategorySelectDrawer";
import Loader from "./Loader";
import PlanSlots from "./PlanSlots";

import type { UseQueryResult } from "@tanstack/react-query";

type SelectedSlot = { meal: string; category: string };

type EditablePlanSlotsProps = {
  options: UseQueryResult<DayOptions | null>;
  scope: SelectScope;
  saving: boolean;
  savedMessage: string;
  onSave: (slot: SelectedSlot & { choices: OptionValues[] }) => Promise<unknown>;
  /** Only for a date, which can go back to its weekly plan. */
  onUseWeeklyPlan?: (slot: SelectedSlot) => Promise<unknown>;
  /** Shown above the boxes while nothing is chosen in any of them. */
  emptyNote?: ReactNode;
};

/**
 * The categories of a date or weekday, and the panel that changes one of them. Give it the date
 * or weekday as key, so an open panel never outlives it.
 */
export default function EditablePlanSlots({
  options,
  scope,
  saving,
  savedMessage,
  onSave,
  onUseWeeklyPlan,
  emptyNote,
}: EditablePlanSlotsProps) {
  const { addCustomOption, removeCustomOption } = useCustomOptionActions();
  const setPreference = useSetCategoryPreference();
  const showToast = useToast();
  const [selected, setSelected] = useState<SelectedSlot | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const selectedRef = useRef(selected);

  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);

  // Awaited instead of using the callbacks of mutate, which don't run if the user has moved to
  // another day by then. A failed save must always be reported.
  async function finish(slot: SelectedSlot, request: Promise<unknown>) {
    try {
      await request;
      showToast({ message: savedMessage });
      if (selectedRef.current === slot) {
        setDrawerOpen(false);
      }
    } catch (error) {
      showToast({ message: dietPlanErrorMessage(error), variant: "error" });
    }
  }

  async function changeMultiSelect(categoryName: string, enabled: boolean) {
    try {
      await setPreference.mutateAsync({ category: categoryName, multi_select: enabled });
    } catch (error) {
      showToast({ message: dietPlanErrorMessage(error), variant: "error" });
      throw error;
    }
  }

  let content;
  if (options.isError) {
    content = <p role="alert">{dietPlanErrorMessage(options.error)}</p>;
  } else if (options.isPending) {
    content = <Loader label={t("LOADING_YOUR_DAY")} />;
  } else if (options.data === null) {
    content = <p>{t("NO_OPTIONS_FOR_DAY")}</p>;
  } else {
    const { meals } = options.data;
    const empty = meals.every(({ categories }) =>
      categories.every(({ choices }) => choices.length === 0),
    );
    content = (
      <>
        {empty ? emptyNote : null}
        <PlanSlots
          meals={meals}
          onSelect={(meal, category) => {
            setSelected({ meal, category });
            setDrawerOpen(true);
          }}
        />
      </>
    );
  }

  // Looked up on every render, so the panel sees new custom options. It also stays open when a
  // refresh fails, to keep a choice that isn't saved yet.
  const category = options.data?.meals
    .find(({ meal }) => meal === selected?.meal)
    ?.categories.find((entry) => entry.category === selected?.category);

  return (
    <>
      {content}
      {selected !== null && category !== undefined ? (
        <CategorySelectDrawer
          open={drawerOpen}
          meal={selected.meal}
          category={category}
          scope={scope}
          saving={saving}
          onSave={(choices) => void finish(selected, onSave({ ...selected, choices }))}
          onUseWeeklyPlan={
            onUseWeeklyPlan && (() => void finish(selected, onUseWeeklyPlan(selected)))
          }
          onAddCustomOption={addCustomOption}
          onDeleteCustomOption={removeCustomOption}
          onMultiSelectChange={(enabled) => changeMultiSelect(selected.category, enabled)}
          onClose={() => setDrawerOpen(false)}
          onClosed={() => setSelected(null)}
        />
      ) : null}
    </>
  );
}

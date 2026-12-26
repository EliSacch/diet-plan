import { useState } from "react";

import { useSearchParams } from "react-router-dom";

import { dietPlanErrorMessage, useActiveDietPlan } from "../hooks/useActiveDietPlan";
import { useCustomOptionActions } from "../hooks/useCustomOptionActions";
import { useDayOptions, useSaveDaySlot } from "../hooks/useDay";
import { useToast } from "../hooks/useToast";
import { t } from "../i18n";
import PageLayout from "../layouts/PageLayout";
import type { OptionValues } from "../types/day";
import {
  addDays,
  parseIsoDate,
  startOfPreviousWeek,
  todayIso,
  toIsoDate,
  weekdayIndex,
} from "../utils/date";

import CategorySelectDrawer from "../components/CategorySelectDrawer";
import DateStrip from "../components/DateStrip";
import Loader from "../components/Loader";
import NoDietPlan from "../components/NoDietPlan";
import PlanSlots from "../components/PlanSlots";

import "../styles/plan-sections.css";

function resolveSelectedDate(param: string | null, dayCount: number, minDate: Date) {
  const requested = param === null ? null : parseIsoDate(param);
  let candidate = requested === null || requested < minDate ? parseIsoDate(todayIso())! : requested;
  // minDate is a Monday, which every plan covers, so this never goes past it.
  if (dayCount > 0) {
    while (weekdayIndex(candidate) >= dayCount) {
      candidate = addDays(candidate, -1);
    }
  }
  return toIsoDate(candidate);
}

type SelectedSlot = { meal: string; category: string };

/** The categories of one date. Give it the date as key, so an open panel never outlives it. */
function DaySlots({ date }: { date: string }) {
  const options = useDayOptions(date);
  const save = useSaveDaySlot();
  const { addCustomOption, removeCustomOption } = useCustomOptionActions();
  const showToast = useToast();
  const [selected, setSelected] = useState<SelectedSlot | null>(null);

  // Awaited instead of using the callbacks of mutate, which don't run if the user has moved to
  // another date by then. A failed save must always be reported.
  async function saveSlot(slot: SelectedSlot, choices: OptionValues[] | null) {
    try {
      await save.mutateAsync({ date, ...slot, choices });
      showToast({ message: t("DAY_SAVED") });
      setSelected((current) => (current === slot ? null : current));
    } catch (error) {
      showToast({ message: dietPlanErrorMessage(error), variant: "error" });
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
    content = (
      <PlanSlots
        meals={options.data.meals}
        onSelect={(meal, category) => setSelected({ meal, category })}
      />
    );
  }

  // Looked up on every render, so the panel sees new custom options.
  const category = options.data?.meals
    .find(({ meal }) => meal === selected?.meal)
    ?.categories.find((entry) => entry.category === selected?.category);

  return (
    <>
      {content}
      {selected !== null && category !== undefined ? (
        <CategorySelectDrawer
          meal={selected.meal}
          category={category}
          scope={{ date }}
          saving={save.isPending}
          onSave={(choices) => void saveSlot(selected, choices)}
          onUseWeeklyPlan={() => void saveSlot(selected, null)}
          onAddCustomOption={addCustomOption}
          onDeleteCustomOption={removeCustomOption}
          onClose={() => setSelected(null)}
        />
      ) : null}
    </>
  );
}

export default function Home() {
  const [searchParams, setSearchParams] = useSearchParams();
  const plan = useActiveDietPlan();

  function selectDate(isoDate: string) {
    if (isoDate === todayIso()) {
      setSearchParams({});
    } else {
      setSearchParams({ date: isoDate });
    }
  }

  let content;
  if (plan.isPending) {
    content = <Loader label={t("LOADING_YOUR_DIET_PLAN")} />;
  } else if (plan.isError) {
    content = <p role="alert">{dietPlanErrorMessage(plan.error)}</p>;
  } else if (plan.data === null) {
    content = <NoDietPlan welcome />;
  } else {
    const minDate = startOfPreviousWeek(parseIsoDate(todayIso())!);
    const dayCount = plan.data.days.length;
    const selectedDate = resolveSelectedDate(searchParams.get("date"), dayCount, minDate);
    content = (
      <div className="plan-sections">
        <DateStrip
          value={selectedDate}
          onChange={selectDate}
          minDate={minDate}
          isDateDisabled={(candidate) => weekdayIndex(candidate) >= dayCount}
        />
        <DaySlots key={selectedDate} date={selectedDate} />
      </div>
    );
  }

  return <PageLayout title={t("HOME")}>{content}</PageLayout>;
}

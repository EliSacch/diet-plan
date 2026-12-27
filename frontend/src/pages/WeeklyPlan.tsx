import { useSearchParams } from "react-router-dom";

import { dietPlanErrorMessage, useActiveDietPlan } from "../hooks/useActiveDietPlan";
import { useSaveWeeklySlot, useWeeklyPlan } from "../hooks/useWeeklyPlan";
import { t } from "../i18n";
import PageLayout from "../layouts/PageLayout";

import DayPicker from "../components/DayPicker";
import DayTransition from "../components/DayTransition";
import EditablePlanSlots from "../components/EditablePlanSlots";
import InactiveChoices from "../components/InactiveChoices";
import Loader from "../components/Loader";
import NoDietPlan from "../components/NoDietPlan";

import "../styles/plan-sections.css";

/** 0 for Monday, which is also the fallback for a weekday the diet doesn't have. */
function resolveWeekday(param: string | null, dayCount: number) {
  const weekday = param !== null && /^\d$/.test(param) ? Number(param) : 0;
  return weekday < dayCount ? weekday : 0;
}

function WeekdaySlots({ weekday }: { weekday: number }) {
  const options = useWeeklyPlan(weekday);
  const save = useSaveWeeklySlot();

  return (
    <EditablePlanSlots
      options={options}
      scope={{ weekday }}
      saving={save.isPending}
      savedMessage={t("WEEKLY_PLAN_SAVED")}
      onSave={(slot) => save.mutateAsync({ weekday, ...slot })}
    />
  );
}

export default function WeeklyPlan() {
  const [searchParams, setSearchParams] = useSearchParams();
  const plan = useActiveDietPlan();

  let content;
  if (plan.isPending) {
    content = <Loader label={t("LOADING_YOUR_DIET_PLAN")} />;
  } else if (plan.isError) {
    content = <p role="alert">{dietPlanErrorMessage(plan.error)}</p>;
  } else if (plan.data === null) {
    content = <NoDietPlan />;
  } else {
    const days = plan.data.days.map(({ day }) => day);
    const weekday = resolveWeekday(searchParams.get("weekday"), days.length);
    content = (
      <div className="plan-sections">
        <DayPicker
          days={days}
          value={weekday}
          onChange={(index) => setSearchParams({ weekday: String(index) })}
        />
        <p className="plan-sections-note">{t("WEEKLY_PLAN_HINT")}</p>
        <DayTransition value={weekday}>
          <WeekdaySlots key={weekday} weekday={weekday} />
        </DayTransition>
        <InactiveChoices />
      </div>
    );
  }

  return <PageLayout title={t("WEEKLY_PLAN")}>{content}</PageLayout>;
}

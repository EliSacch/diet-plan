import { Link, useSearchParams } from "react-router-dom";

import { dietPlanErrorMessage, useActiveDietPlan } from "../hooks/useActiveDietPlan";
import { useDayOptions, useSaveDaySlot } from "../hooks/useDay";
import { t } from "../i18n";
import PageLayout from "../layouts/PageLayout";
import {
  addDays,
  parseIsoDate,
  startOfPreviousWeek,
  todayIso,
  toIsoDate,
  weekdayIndex,
} from "../utils/date";

import DateStrip from "../components/DateStrip";
import DayTransition from "../components/DayTransition";
import EditablePlanSlots from "../components/EditablePlanSlots";
import Loader from "../components/Loader";
import NoDietPlan from "../components/NoDietPlan";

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

function DaySlots({ date }: { date: string }) {
  const options = useDayOptions(date);
  const save = useSaveDaySlot();
  // The weekly plan only changes days from today onwards, so it can't fill in a past day.
  const canFollowWeeklyPlan = date >= todayIso();

  return (
    <EditablePlanSlots
      options={options}
      scope={{ date }}
      saving={save.isPending}
      savedMessage={t("DAY_SAVED")}
      onSave={(slot) => save.mutateAsync({ date, ...slot })}
      onUseWeeklyPlan={(slot) => save.mutateAsync({ date, ...slot, choices: null })}
      emptyNote={
        canFollowWeeklyPlan ? (
          <p className="plan-sections-note">
            {t("NO_CHOICES_FOR_DAY")}{" "}
            <Link to={`/weekly-plan?weekday=${weekdayIndex(parseIsoDate(date)!)}`}>
              {t("SET_UP_WEEKLY_PLAN")}
            </Link>
          </p>
        ) : null
      }
    />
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
        <DayTransition value={selectedDate}>
          <DaySlots key={selectedDate} date={selectedDate} />
        </DayTransition>
      </div>
    );
  }

  return <PageLayout title={t("HOME")}>{content}</PageLayout>;
}

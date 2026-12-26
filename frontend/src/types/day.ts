import type { PlanOption } from "./diet-plan";

export type DayChoice = {
  meal: string;
  category: string;
  name: string;
  amount: number | null;
  unit: string | null;
};

export type Day = {
  date: string;
  choices: DayChoice[];
};

export type OptionValues = Pick<PlanOption, "name" | "amount" | "unit">;

export type CustomOptionValues = OptionValues & {
  id: number;
};

export type DayOptionsCategory = {
  category: string;
  options: PlanOption[];
  custom_options: CustomOptionValues[];
  /** The choices that are not listed in options or custom_options. */
  current: OptionValues[];
  choices: OptionValues[];
  /** The category was changed for this date. Always false in the weekly plan. */
  overridden: boolean;
  /** A choice from before the current diet that is not offered any more. */
  needs_review: boolean;
  multi_select: boolean;
};

export type DayOptionsMeal = {
  meal: string;
  categories: DayOptionsCategory[];
};

/** An empty list clears the category for the date, and null goes back to the weekly plan. */
export type DaySlotInput = {
  meal: string;
  category: string;
  choices: OptionValues[] | null;
};

export type DaySlot = {
  meal: string;
  category: string;
  choices: OptionValues[];
  overridden: boolean;
};

export type DayOptions = {
  day: string;
  meals: DayOptionsMeal[];
};

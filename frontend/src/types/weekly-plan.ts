import type { OptionValues } from "./day";

/** An empty list clears the category from valid_from onwards. */
export type WeeklySlotInput = {
  meal: string;
  category: string;
  choices: OptionValues[];
  valid_from: string;
};

export type WeeklySlot = WeeklySlotInput;

/** A weekly choice whose category is not in the active diet. */
export type InactiveChoices = {
  weekday: number;
  meal: string;
  category: string;
  choices: OptionValues[];
};

import { isAxiosError } from "axios";

import { t } from "../i18n";
import type { CustomOptionInput } from "../types/custom-option";
import { dietPlanErrorMessage } from "./useActiveDietPlan";
import { useCreateCustomOption, useDeleteCustomOption } from "./useCustomOptions";
import { useToast } from "./useToast";

/** Adds and deletes custom options, and shows a toast with the result. */
export function useCustomOptionActions() {
  const create = useCreateCustomOption();
  const remove = useDeleteCustomOption();
  const showToast = useToast();

  /** Rejects when the option can't be added, so the form can stay open. */
  async function addCustomOption(option: CustomOptionInput) {
    try {
      const created = await create.mutateAsync(option);
      showToast({ message: t("CUSTOM_OPTION_ADDED") });
      return created;
    } catch (error) {
      const message =
        isAxiosError(error) && error.response?.status === 409
          ? t("CUSTOM_OPTION_EXISTS")
          : dietPlanErrorMessage(error);
      showToast({ message, variant: "error" });
      throw error;
    }
  }

  function removeCustomOption(id: number) {
    remove.mutate(id, {
      onSuccess: () => showToast({ message: t("CUSTOM_OPTION_DELETED") }),
      onError: (error) => showToast({ message: dietPlanErrorMessage(error), variant: "error" }),
    });
  }

  return { addCustomOption, removeCustomOption };
}

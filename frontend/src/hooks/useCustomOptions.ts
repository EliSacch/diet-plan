import { useMutation, useQueryClient } from "@tanstack/react-query";

import { createCustomOption, deleteCustomOption } from "../api/custom-options";
import { planOptionsQueryKey } from "../api/queryKeys";
import type { CustomOptionInput } from "../types/custom-option";

export function useCreateCustomOption() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (option: CustomOptionInput) => createCustomOption(option),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: planOptionsQueryKey }),
  });
}

export function useDeleteCustomOption() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => deleteCustomOption(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: planOptionsQueryKey }),
  });
}

export const profileQueryKey = ["profile"] as const;

export const sessionsQueryKey = ["sessions"] as const;

/**
 * Shared by the options of every date and weekday, which all have the DayOptions shape.
 * Refresh the whole family when something can change several of them.
 */
export const planOptionsQueryKey = ["plan-options"] as const;

export const inactiveChoicesQueryKey = ["inactive-choices"] as const;

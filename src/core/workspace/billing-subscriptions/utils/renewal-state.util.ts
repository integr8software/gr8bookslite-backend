const MsPerDay = 86_400_000;
const DueSoonThresholdDays = 7;

export const WorkspaceBillingRenewalStates = ['OVERDUE', 'DUE_TODAY', 'DUE_SOON', 'SCHEDULED'] as const;
export type WorkspaceBillingRenewalStateCode = (typeof WorkspaceBillingRenewalStates)[number];

export type CalculatedRenewalState = {
  renewalDate: string | null;
  state: WorkspaceBillingRenewalStateCode;
  daysUntilRenewal: number | null;
  statusLabel: string;
  trialEndsAt: string | null;
  trialDaysRemaining: number | null;
  trialStatusLabel: string | null;
};

export function toIsoDateString(value: Date | null | undefined): string | null {
  if (!value || Number.isNaN(value.getTime())) {
    return null;
  }

  return value.toISOString().slice(0, 10);
}

function toUtcDayStartMs(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

export function calculateDaysBetweenDates(target: Date, now = new Date()): number {
  const targetDayMs = toUtcDayStartMs(target);
  const nowDayMs = toUtcDayStartMs(now);

  return Math.round((targetDayMs - nowDayMs) / MsPerDay);
}

export function calculateRenewalAndTrialState(input: {
  nextBillingAt?: Date | null;
  endsAt?: Date | null;
  trialEndsAt?: Date | null;
  cancelAtPeriodEnd?: boolean;
  now?: Date;
}): CalculatedRenewalState {
  const now = input.now ?? new Date();
  const effectiveRenewalDate = input.nextBillingAt ?? input.endsAt ?? input.trialEndsAt ?? null;
  const renewalDate = toIsoDateString(effectiveRenewalDate);
  const trialEndsAt = toIsoDateString(input.trialEndsAt);

  let trialDaysRemaining: number | null = null;
  let trialStatusLabel: string | null = null;

  if (input.trialEndsAt && !Number.isNaN(input.trialEndsAt.getTime())) {
    const rawTrialDays = calculateDaysBetweenDates(input.trialEndsAt, now);
    trialDaysRemaining = Math.max(0, rawTrialDays);
    trialStatusLabel = trialDaysRemaining === 0 ? 'Trial ends today' : `${trialDaysRemaining} trial days left`;
  }

  if (input.cancelAtPeriodEnd) {
    const daysUntilRenewal = effectiveRenewalDate ? calculateDaysBetweenDates(effectiveRenewalDate, now) : null;
    return {
      renewalDate,
      state: 'SCHEDULED',
      daysUntilRenewal,
      statusLabel: 'Cancels at period end',
      trialEndsAt,
      trialDaysRemaining,
      trialStatusLabel,
    };
  }

  if (!effectiveRenewalDate || Number.isNaN(effectiveRenewalDate.getTime())) {
    return {
      renewalDate: null,
      state: 'SCHEDULED',
      daysUntilRenewal: null,
      statusLabel: 'Scheduled',
      trialEndsAt,
      trialDaysRemaining,
      trialStatusLabel,
    };
  }

  const daysUntilRenewal = calculateDaysBetweenDates(effectiveRenewalDate, now);

  if (daysUntilRenewal < 0) {
    return {
      renewalDate,
      state: 'OVERDUE',
      daysUntilRenewal,
      statusLabel: `${Math.abs(daysUntilRenewal)} days overdue`,
      trialEndsAt,
      trialDaysRemaining,
      trialStatusLabel,
    };
  }

  if (daysUntilRenewal === 0) {
    return {
      renewalDate,
      state: 'DUE_TODAY',
      daysUntilRenewal: 0,
      statusLabel: 'Due today',
      trialEndsAt,
      trialDaysRemaining,
      trialStatusLabel,
    };
  }

  if (daysUntilRenewal <= DueSoonThresholdDays) {
    return {
      renewalDate,
      state: 'DUE_SOON',
      daysUntilRenewal,
      statusLabel: `Renews in ${daysUntilRenewal} days`,
      trialEndsAt,
      trialDaysRemaining,
      trialStatusLabel,
    };
  }

  return {
    renewalDate,
    state: 'SCHEDULED',
    daysUntilRenewal,
    statusLabel: `Scheduled (${daysUntilRenewal}d)`,
    trialEndsAt,
    trialDaysRemaining,
    trialStatusLabel,
  };
}

export function isUpcomingOrAttentionRenewalState(state: WorkspaceBillingRenewalStateCode): boolean {
  return state === 'OVERDUE' || state === 'DUE_TODAY' || state === 'DUE_SOON';
}

import type {
  EligibilityResult,
  EligibilityStatusState,
  PendingConditionQuestion,
  VisaCategory,
} from './types';

export const VISA_CATEGORY_RANK: Record<VisaCategory, number> = {
  visa_free: 8,
  visa_held: 7,
  visa_on_arrival: 6,
  eta: 5,
  evisa: 4,
  more_information_required: 3,
  visa_required: 2,
  no_admission: 1,
  unknown: 0,
};

const CONDITIONAL_ARRIVAL_PATTERN =
  /\b(fee|discover qatar|yellow fever|temporary|registration|declaration|ed form|etravel|mdac|tdac|arrival card|pre-arrival|permit|authorization|sponsorship)\b/i;

export function formatEligibilityStateLabel(state: EligibilityStatusState): string {
  switch (state) {
    case 'confirmed_eligibility':
      return 'Confirmed eligibility';
    case 'conditional_eligibility':
      return 'Conditional eligibility';
    case 'more_information_required':
      return 'More information required';
    case 'visa_required':
      return 'Visa required';
    case 'no_admission':
      return 'No admission';
    case 'unknown_unverified':
      return 'Unknown / unverified';
    case 'destination_visa_held':
      return 'Destination visa already held';
  }
}

export function computeEligibilityStatusState(
  result: Pick<
    EligibilityResult,
    'category' | 'eligibilityBasis' | 'conditions' | 'pendingQuestions'
  >
): EligibilityStatusState {
  if (result.category === 'visa_held') {
    return 'destination_visa_held';
  }

  if (
    result.category === 'more_information_required' ||
    (result.pendingQuestions && result.pendingQuestions.length > 0)
  ) {
    return 'more_information_required';
  }

  if (result.category === 'no_admission') {
    return 'no_admission';
  }

  if (result.category === 'visa_required') {
    return 'visa_required';
  }

  if (result.category === 'unknown') {
    return 'unknown_unverified';
  }

  if (
    result.category === 'visa_on_arrival' ||
    result.category === 'evisa' ||
    result.category === 'eta'
  ) {
    return 'conditional_eligibility';
  }

  // visa_free
  if (result.eligibilityBasis !== 'passport_only') {
    return 'conditional_eligibility';
  }

  if (result.conditions.some((cond) => CONDITIONAL_ARRIVAL_PATTERN.test(cond))) {
    return 'conditional_eligibility';
  }

  return 'confirmed_eligibility';
}

export function filterAndDeduplicatePendingQuestions(
  questions: readonly PendingConditionQuestion[],
  currentTopVerifiedRank: number
): PendingConditionQuestion[] {
  if (currentTopVerifiedRank >= VISA_CATEGORY_RANK.visa_held) {
    return [];
  }

  const byKey = new Map<string, PendingConditionQuestion>();
  for (const q of questions) {
    if (VISA_CATEGORY_RANK[q.potentialCategory] <= currentTopVerifiedRank) {
      continue;
    }
    const key = `${q.targetLayer}:${q.targetId}:${q.field}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, q);
    } else {
      const existingRank = VISA_CATEGORY_RANK[existing.potentialCategory];
      const nextRank = VISA_CATEGORY_RANK[q.potentialCategory];
      const existingDays = existing.minValidityDays ?? 0;
      const nextDays = q.minValidityDays ?? 0;
      if (nextDays > existingDays || nextRank > existingRank) {
        byKey.set(key, q);
      }
    }
  }

  return Array.from(byKey.values());
}

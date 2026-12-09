import type {
  ApplicableValidityRequirement,
  ConfidenceStatus,
  PassportValidityProfile,
  PendingConditionQuestion,
  RuleSourceRef,
  ValidityAnchor,
  VisaCategory,
} from './types';

export const VALIDITY_REMINDER_NOTIFICATION =
  'Travel document reminder: This map initially assumes your passport and selected visas have at least 6 months of validity remaining. Always verify the specific validity requirements of your destination before travelling.';

export function diffDaysIso(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.floor((toUtc - fromUtc) / 86_400_000);
}

export interface PassportValidityCheckOutcome {
  status: 'satisfied' | 'needs_more_info' | 'disqualified';
  reason?: string;
  disqualificationReason?: string;
  applicableRequirements: ApplicableValidityRequirement[];
  satisfiedConditions: string[];
  missingConditions: string[];
  assumptionDisclosures: string[];
  pendingQuestions?: PendingConditionQuestion[];
}

export function parsePassportValidityRequirement(cond: string): {
  minDays: number;
  anchor: ValidityAnchor;
  isBeyondDeparture: boolean;
  isBeyondStay: boolean;
} | null {
  const cleanedCond = cond.replace(/issued\s+within\s+(?:the\s+)?(?:last\s+)?\d+\s+years?/gi, '');
  const validityText = cleanedCond.replace(/(?:stays?\s+)?up\s+to\s+\d+\s+days?/gi, '');

  if (/from\s*issue|valid\s*\d+\s*(?:years?|months?|days?)\s*from\s*issue/i.test(validityText)) {
    return null;
  }

  const isPassportRelated = /passport|travel\s*doc(?:ument)?/i.test(validityText);
  const isDeparture =
    /beyond\s*(?:the\s*(?:date\s*of\s*|period\s*of\s*)?)?(?:intended\s*|planned\s*)?departure/i.test(
      validityText
    );
  const isStay =
    /beyond\s*(?:the\s*(?:period\s*of\s*)?)?(?:intended\s*|planned\s*)?stay/i.test(
      validityText
    ) || /beyond\s*visa\s*expiration/i.test(validityText);
  const isArrival =
    /from\s*arrival/i.test(validityText) ||
    /beyond\s*arrival/i.test(validityText) ||
    /on\s*arrival/i.test(validityText);

  const yearMatch = validityText.match(/(\d+)\s*years?/i);
  const monthMatch = validityText.match(/(\d+)\s*months?/i);
  const dayMatch = validityText.match(/(\d+)\s*days?/i);

  if (!isDeparture && !isStay && !isArrival && !isPassportRelated) {
    return null;
  }

  if (!yearMatch && !monthMatch && !dayMatch) {
    return null;
  }

  let anchor: ValidityAnchor = 'from_arrival';
  if (isDeparture) {
    anchor = 'beyond_departure';
  } else if (isStay) {
    anchor = 'beyond_stay';
  }

  let minDays = 180;
  if (yearMatch) {
    minDays = parseInt(yearMatch[1], 10) * 365;
  } else if (monthMatch) {
    minDays = parseInt(monthMatch[1], 10) * 30;
  } else if (dayMatch) {
    minDays = parseInt(dayMatch[1], 10);
  }

  return {
    minDays,
    anchor,
    isBeyondDeparture: isDeparture,
    isBeyondStay: isStay,
  };
}

/**
 * Pure evaluator for passport validity requirements against the travel profile.
 * - By default (ASSUME_6_MONTHS), assumes passport and selected visas remain valid
 *   for at least six months beyond planned return date.
 * - Requirements <= 180 days (or where planned stay + requirement <= 180 days)
 *   are satisfied by the assumption without prompting the user.
 * - Discloses the assumption transparently in UI and outcome metadata.
 * - If user provides custom expiry date or switches to custom_expiry mode, strictly evaluates.
 * - Prompts only if destination requires > 6 months or exceeds 6-month assumption period.
 */
export function evaluatePassportValidityRequirements(
  conditions: readonly string[],
  destinationCode: string,
  potentialCategory: VisaCategory,
  passportValidity: PassportValidityProfile | null | undefined,
  evaluationDate: string,
  plannedStayDays?: number | null
): PassportValidityCheckOutcome {
  if (potentialCategory === 'visa_required' || potentialCategory === 'no_admission') {
    return {
      status: 'satisfied',
      applicableRequirements: [],
      satisfiedConditions: [],
      missingConditions: [],
      assumptionDisclosures: [],
    };
  }

  const mode = passportValidity?.documentValidityMode ?? 'assume_6_months';
  const applicableRequirements: ApplicableValidityRequirement[] = [];
  const satisfiedConditions: string[] = [];
  const missingConditions: string[] = [];
  const assumptionDisclosures: string[] = [];
  const pendingQuestions: PendingConditionQuestion[] = [];

  let isDisqualified = false;
  let disqualificationReason: string | undefined;

  // 1. Check direct passport expiry date if provided
  let remainingDays: number | null = null;
  if (passportValidity?.expiryDate) {
    remainingDays = diffDaysIso(evaluationDate, passportValidity.expiryDate);
    if (remainingDays < 0) {
      return {
        status: 'disqualified',
        disqualificationReason: `Your passport expired on ${passportValidity.expiryDate} and does not qualify for entry.`,
        applicableRequirements: [
          {
            layer: 'passport',
            targetId: 'passport',
            targetLabel: 'Passport',
            requirementText: 'Passport must be unexpired and valid for travel',
            minDays: 0,
            anchor: 'from_arrival',
            isSatisfiedByAssumption: false,
            isConfirmedByUser: true,
            isDisqualified: true,
            disqualificationReason: `Expired on ${passportValidity.expiryDate}`,
          },
        ],
        satisfiedConditions: [],
        missingConditions: ['Valid, unexpired passport'],
        assumptionDisclosures: [],
      };
    }
  }

  for (const cond of conditions) {
    const parsed = parsePassportValidityRequirement(cond);
    if (!parsed) continue;

    const { minDays, anchor, isBeyondDeparture, isBeyondStay } = parsed;

    // A. Actual expiry date provided by user
    if (remainingDays !== null) {
      if (remainingDays < minDays) {
        isDisqualified = true;
        disqualificationReason = `${destinationCode} requires passport validity of at least ${minDays} days (${cond}). Your passport expires on ${passportValidity?.expiryDate} (${remainingDays} days remaining).`;
        applicableRequirements.push({
          layer: 'passport',
          targetId: 'passport',
          targetLabel: 'Passport',
          requirementText: cond,
          minDays,
          anchor,
          isSatisfiedByAssumption: false,
          isConfirmedByUser: true,
          isDisqualified: true,
          disqualificationReason,
        });
        missingConditions.push(`Passport valid for at least ${minDays} days`);
        break;
      }

      satisfiedConditions.push(
        `Passport validity confirmed (${remainingDays} days remaining, satisfies ${minDays}-day requirement)`
      );
      applicableRequirements.push({
        layer: 'passport',
        targetId: 'passport',
        targetLabel: 'Passport',
        requirementText: cond,
        minDays,
        anchor,
        isSatisfiedByAssumption: false,
        isConfirmedByUser: true,
        isDisqualified: false,
      });
      continue;
    }

    // B. Check explicit user rejection or confirmation
    const isConfirmed =
      (isBeyondDeparture && passportValidity?.confirmedBeyondDeparture6m === true) ||
      (isBeyondStay &&
        (passportValidity?.confirmedBeyondStay3m === true ||
          passportValidity?.confirmedBeyondDeparture3m === true)) ||
      (passportValidity?.confirmedValidityDays !== null &&
        passportValidity?.confirmedValidityDays !== undefined &&
        passportValidity.confirmedValidityDays >= minDays);

    const isRejected =
      (isBeyondDeparture && passportValidity?.confirmedBeyondDeparture6m === false) ||
      (isBeyondStay &&
        (passportValidity?.confirmedBeyondStay3m === false ||
          passportValidity?.confirmedBeyondDeparture3m === false)) ||
      (passportValidity?.maxRemainingValidityDays !== null &&
        passportValidity?.maxRemainingValidityDays !== undefined &&
        passportValidity.maxRemainingValidityDays < minDays);

    if (isRejected) {
      isDisqualified = true;
      disqualificationReason = `${destinationCode} requires passport validity of at least ${minDays} days (${cond}).`;
      applicableRequirements.push({
        layer: 'passport',
        targetId: 'passport',
        targetLabel: 'Passport',
        requirementText: cond,
        minDays,
        anchor,
        isSatisfiedByAssumption: false,
        isConfirmedByUser: true,
        isDisqualified: true,
        disqualificationReason,
      });
      missingConditions.push(`Passport valid for at least ${minDays} days`);
      break;
    }

    if (isConfirmed) {
      satisfiedConditions.push(`Passport validity confirmed for at least ${minDays} days`);
      applicableRequirements.push({
        layer: 'passport',
        targetId: 'passport',
        targetLabel: 'Passport',
        requirementText: cond,
        minDays,
        anchor,
        isSatisfiedByAssumption: false,
        isConfirmedByUser: true,
        isDisqualified: false,
      });
      continue;
    }

    // C. Default assumption: ASSUME_6_MONTHS satisfies requirements <= 180 days without prompting
    if (mode === 'assume_6_months' && minDays <= 180) {
      satisfiedConditions.push('Document validity satisfied by 6-month global profile assumption');
      assumptionDisclosures.push(
        'Document validity assumed to be at least six months beyond your planned return date. Actual document expiry has not been verified.'
      );
      applicableRequirements.push({
        layer: 'passport',
        targetId: 'passport',
        targetLabel: 'Passport',
        requirementText: cond,
        minDays,
        anchor,
        isSatisfiedByAssumption: true,
        assumptionDescription:
          'Document validity assumed to be at least six months beyond your planned return date. Actual document expiry has not been verified.',
        isConfirmedByUser: false,
        isDisqualified: false,
      });
      continue;
    }

    // In custom_expiry mode without date, standard arrival validity <= 180 days is satisfied;
    // only beyond-departure, beyond-stay, or requirements > 180 days require specific confirmation.
    const needsSpecificConfirmation = isBeyondDeparture || isBeyondStay || minDays > 180;
    if (mode === 'custom_expiry' && !needsSpecificConfirmation) {
      satisfiedConditions.push(`Passport validity condition met (${cond})`);
      applicableRequirements.push({
        layer: 'passport',
        targetId: 'passport',
        targetLabel: 'Passport',
        requirementText: cond,
        minDays,
        anchor,
        isSatisfiedByAssumption: false,
        isConfirmedByUser: false,
        isDisqualified: false,
      });
      continue;
    }

    // D. Requirement exceeds 6 months (> 180 days) OR special validity requirement in custom_expiry mode: prompt user
    missingConditions.push(`Passport valid for at least ${minDays} days`);
    applicableRequirements.push({
      layer: 'passport',
      targetId: 'passport',
      targetLabel: 'Passport',
      requirementText: cond,
      minDays,
      anchor,
      isSatisfiedByAssumption: false,
      isConfirmedByUser: false,
      isDisqualified: false,
    });

    const questionField = isBeyondDeparture
      ? 'pass_beyond_departure_6m'
      : isBeyondStay
        ? 'pass_beyond_stay_3m'
        : 'pass_min_validity';

    const questionPrompt = isBeyondDeparture
      ? 'Does your passport remain valid for at least six months beyond your planned departure date?'
      : isBeyondStay
        ? 'Does your passport remain valid for at least three months beyond your planned stay / visa expiration?'
        : `Does your passport have at least ${minDays > 300 ? '1 year' : Math.round(minDays / 30) + ' months'} of validity remaining?`;

    pendingQuestions.push({
      questionId: `${questionField}:${destinationCode}`,
      targetLayer: 'passport',
      targetId: 'passport',
      targetLabel: 'Passport',
      field: questionField,
      prompt: questionPrompt,
      explanation: `${destinationCode} immigration rules require ${cond}.`,
      potentialCategory,
      minValidityDays: minDays,
      allowExpiryDateInput: true,
      options: [
        {
          value: 'true',
          label: `Yes, meets requirement`,
        },
        {
          value: 'false',
          label: `No, does not meet requirement`,
        },
      ],
    });
  }

  if (isDisqualified) {
    return {
      status: 'disqualified',
      disqualificationReason,
      applicableRequirements,
      satisfiedConditions,
      missingConditions,
      assumptionDisclosures,
    };
  }

  if (pendingQuestions.length > 0) {
    return {
      status: 'needs_more_info',
      applicableRequirements,
      satisfiedConditions,
      missingConditions,
      assumptionDisclosures,
      pendingQuestions,
    };
  }

  return {
    status: 'satisfied',
    applicableRequirements,
    satisfiedConditions,
    missingConditions,
    assumptionDisclosures,
  };
}

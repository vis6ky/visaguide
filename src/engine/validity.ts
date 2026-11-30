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

/**
 * Pure evaluator for passport validity requirements against the travel profile.
 * - Assumes passport has >= 180 days (6 months) validity remaining from arrival.
 * - If destination requires validity beyond departure or stay, triggers needs_more_info (Orange)
 *   unless confirmed by the user.
 * - If user confirms, condition is satisfied.
 * - If user reports < required days or expired, resolves to disqualified (fallback to visa_required).
 */
export function evaluatePassportValidityRequirements(
  conditions: readonly string[],
  destinationCode: string,
  potentialCategory: VisaCategory,
  passportValidity: PassportValidityProfile | null | undefined,
  evaluationDate: string
): PassportValidityCheckOutcome {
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

  // 2. Inspect each condition for passport validity anchors
  for (const cond of conditions) {
    // Condition A: 6 months beyond departure (PH, WS, KI, CK, etc.)
    if (/6\s*months?\s*beyond\s*(intended\s*)?departure/i.test(cond)) {
      const isConfirmed = passportValidity?.confirmedBeyondDeparture6m === true;
      const isRejected = passportValidity?.confirmedBeyondDeparture6m === false;

      // If user entered expiry date, check if remaining days is >= 180 + 30 days buffer
      const meetsByDate = remainingDays !== null && remainingDays >= 210;
      const failsByDate = remainingDays !== null && remainingDays < 180;

      if (isRejected || failsByDate) {
        isDisqualified = true;
        disqualificationReason = `${destinationCode} requires passport validity of at least six months beyond your planned departure date.`;
        applicableRequirements.push({
          layer: 'passport',
          targetId: 'passport',
          targetLabel: 'Passport',
          requirementText: 'Valid at least 6 months beyond intended departure',
          minDays: 180,
          anchor: 'beyond_departure',
          isSatisfiedByAssumption: false,
          isConfirmedByUser: true,
          isDisqualified: true,
          disqualificationReason,
        });
        missingConditions.push('Passport valid at least 6 months beyond departure');
        break;
      }

      if (isConfirmed || meetsByDate) {
        satisfiedConditions.push(
          'Passport validity confirmed for at least 6 months beyond planned departure'
        );
        applicableRequirements.push({
          layer: 'passport',
          targetId: 'passport',
          targetLabel: 'Passport',
          requirementText: 'Valid at least 6 months beyond intended departure',
          minDays: 180,
          anchor: 'beyond_departure',
          isSatisfiedByAssumption: false,
          isConfirmedByUser: true,
          isDisqualified: false,
        });
      } else {
        // Needs user confirmation — NOT satisfied by default 6-month from arrival assumption!
        missingConditions.push('Passport valid at least 6 months beyond intended departure');
        applicableRequirements.push({
          layer: 'passport',
          targetId: 'passport',
          targetLabel: 'Passport',
          requirementText: 'Valid at least 6 months beyond intended departure',
          minDays: 180,
          anchor: 'beyond_departure',
          isSatisfiedByAssumption: false,
          isConfirmedByUser: false,
          isDisqualified: false,
        });
        pendingQuestions.push({
          questionId: `pass_beyond_departure_6m:${destinationCode}`,
          targetLayer: 'passport',
          targetId: 'passport',
          targetLabel: 'Passport',
          field: 'pass_beyond_departure_6m',
          prompt: 'Does your passport remain valid for at least six months beyond your planned departure date?',
          explanation: `${destinationCode} immigration rules strictly require passport validity of at least six months beyond your planned departure, not merely six months from arrival.`,
          potentialCategory,
          allowExpiryDateInput: true,
          options: [
            {
              value: 'true',
              label: 'Yes, at least 6 months beyond departure',
            },
            {
              value: 'false',
              label: 'No, less than 6 months beyond departure',
            },
          ],
        });
      }
      continue;
    }

    // Condition B: 3 months beyond stay or visa expiration (NU, UZ, etc.)
    if (
      /3\s*months?\s*beyond\s*(intended\s*)?stay/i.test(cond) ||
      /3\s*months?\s*beyond\s*visa\s*expiration/i.test(cond)
    ) {
      const isConfirmed =
        passportValidity?.confirmedBeyondStay3m === true ||
        passportValidity?.confirmedBeyondDeparture3m === true;
      const isRejected =
        passportValidity?.confirmedBeyondStay3m === false ||
        passportValidity?.confirmedBeyondDeparture3m === false;

      const meetsByDate = remainingDays !== null && remainingDays >= 120;
      const failsByDate = remainingDays !== null && remainingDays < 90;

      if (isRejected || failsByDate) {
        isDisqualified = true;
        disqualificationReason = `${destinationCode} requires passport validity of at least three months beyond your stay or visa expiration.`;
        applicableRequirements.push({
          layer: 'passport',
          targetId: 'passport',
          targetLabel: 'Passport',
          requirementText: 'Valid at least 3 months beyond stay / visa expiration',
          minDays: 90,
          anchor: 'beyond_stay',
          isSatisfiedByAssumption: false,
          isConfirmedByUser: true,
          isDisqualified: true,
          disqualificationReason,
        });
        missingConditions.push('Passport valid at least 3 months beyond stay / visa expiration');
        break;
      }

      if (isConfirmed || meetsByDate) {
        satisfiedConditions.push(
          'Passport validity confirmed for at least 3 months beyond stay / visa expiration'
        );
        applicableRequirements.push({
          layer: 'passport',
          targetId: 'passport',
          targetLabel: 'Passport',
          requirementText: 'Valid at least 3 months beyond stay / visa expiration',
          minDays: 90,
          anchor: 'beyond_stay',
          isSatisfiedByAssumption: false,
          isConfirmedByUser: true,
          isDisqualified: false,
        });
      } else {
        missingConditions.push('Passport valid at least 3 months beyond stay / visa expiration');
        applicableRequirements.push({
          layer: 'passport',
          targetId: 'passport',
          targetLabel: 'Passport',
          requirementText: 'Valid at least 3 months beyond stay / visa expiration',
          minDays: 90,
          anchor: 'beyond_stay',
          isSatisfiedByAssumption: false,
          isConfirmedByUser: false,
          isDisqualified: false,
        });
        pendingQuestions.push({
          questionId: `pass_beyond_stay_3m:${destinationCode}`,
          targetLayer: 'passport',
          targetId: 'passport',
          targetLabel: 'Passport',
          field: 'pass_beyond_stay_3m',
          prompt: 'Does your passport remain valid for at least three months beyond your planned stay / visa expiration?',
          explanation: `${destinationCode} requires passport validity extending at least three months beyond the date of your stay or visa expiration.`,
          potentialCategory,
          allowExpiryDateInput: true,
          options: [
            {
              value: 'true',
              label: 'Yes, at least 3 months beyond stay',
            },
            {
              value: 'false',
              label: 'No, less than 3 months',
            },
          ],
        });
      }
      continue;
    }

    // Condition C: Standard 6 months from arrival or minimum 6 months validity
    if (
      /6\s*months?\s*(from\s*arrival|passport\s*validity)/i.test(cond) ||
      /passport\s*valid\s*(for\s*)?(at\s*least\s*)?6\s*months/i.test(cond) ||
      /minimum\s*6\s*months\s*passport\s*validity/i.test(cond)
    ) {
      if (
        (remainingDays !== null && remainingDays < 180) ||
        (passportValidity?.maxRemainingValidityDays !== null &&
          passportValidity?.maxRemainingValidityDays !== undefined &&
          passportValidity.maxRemainingValidityDays < 180)
      ) {
        isDisqualified = true;
        disqualificationReason = `${destinationCode} requires at least 6 months of passport validity on arrival.`;
        applicableRequirements.push({
          layer: 'passport',
          targetId: 'passport',
          targetLabel: 'Passport',
          requirementText: 'Minimum 6 months validity from arrival',
          minDays: 180,
          anchor: 'from_arrival',
          isSatisfiedByAssumption: false,
          isConfirmedByUser: true,
          isDisqualified: true,
          disqualificationReason,
        });
        missingConditions.push('Minimum 6 months passport validity from arrival');
        break;
      }

      // Satisfied by default initial 6-month from arrival assumption!
      satisfiedConditions.push('6-month validity on arrival (profile baseline assumption)');
      assumptionDisclosures.push(
        'Passport validity initially assumed to be at least 6 months (180 days) from arrival (not officially verified).'
      );
      applicableRequirements.push({
        layer: 'passport',
        targetId: 'passport',
        targetLabel: 'Passport',
        requirementText: 'Minimum 6 months validity from arrival',
        minDays: 180,
        anchor: 'from_arrival',
        isSatisfiedByAssumption: true,
        assumptionDescription:
          'Initially assumed based on 6-month passport validity baseline (not officially verified). Always verify before travel.',
        isConfirmedByUser: Boolean(passportValidity?.expiryDate || passportValidity?.confirmedValidityDays),
        isDisqualified: false,
      });
      continue;
    }

    // Condition D: 120 days from arrival (FM)
    if (/120\s*days\s*beyond\s*arrival/i.test(cond)) {
      if (remainingDays !== null && remainingDays < 120) {
        isDisqualified = true;
        disqualificationReason = `${destinationCode} requires at least 120 days of passport validity on arrival.`;
        applicableRequirements.push({
          layer: 'passport',
          targetId: 'passport',
          targetLabel: 'Passport',
          requirementText: 'Valid at least 120 days beyond arrival date',
          minDays: 120,
          anchor: 'from_arrival',
          isSatisfiedByAssumption: false,
          isConfirmedByUser: true,
          isDisqualified: true,
          disqualificationReason,
        });
        missingConditions.push('Passport valid at least 120 days beyond arrival');
        break;
      }

      // Satisfied by 180d assumption (120 <= 180)
      satisfiedConditions.push('120-day validity on arrival (covered by 6-month assumption)');
      assumptionDisclosures.push(
        'Passport validity initially assumed to be at least 6 months (180 days) from arrival, covering the 120-day requirement (not officially verified).'
      );
      applicableRequirements.push({
        layer: 'passport',
        targetId: 'passport',
        targetLabel: 'Passport',
        requirementText: 'Valid at least 120 days beyond arrival date',
        minDays: 120,
        anchor: 'from_arrival',
        isSatisfiedByAssumption: true,
        assumptionDescription:
          '120 days is covered by the 6-month passport baseline assumption.',
        isConfirmedByUser: Boolean(passportValidity?.expiryDate),
        isDisqualified: false,
      });
      continue;
    }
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

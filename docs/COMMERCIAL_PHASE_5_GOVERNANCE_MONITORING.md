# Commercial Phase 5 Governance Monitoring & Rule Change Fanout

## 1. Verified Rule Change Integration
- Source governance monitoring detects changes across global passport, residence, and third-party visa rules.
- When an admin officially approves and publishes a governance update (`VisaGovernanceStore.recordPublishedRuleChange`), the event is recorded in `verified_rule_change_events`.
- The notification intelligence service scans active user accounts (`account_status = 'active'`) with saved trips (`trip_status = 'active'`) matching the target destination code.
- Generates deduplicated alerts (`dedupeKey: rule:${sourceVersionRef}`) ensuring zero duplicate notifications for identical rule versions.

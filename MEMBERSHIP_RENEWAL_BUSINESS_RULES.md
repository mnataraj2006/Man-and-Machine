# Membership Renewal Business Rules

## Validity & Date Rules
1. **Active / Expiring Soon**: Default start date is `currentExpiryDate + 1 day` in the branch timezone (`Asia/Kolkata` default), preserving all remaining paid days.
2. **Expired / Cancelled / No Active Membership**: Default start date is `today` in the branch timezone (never auto-backdated).
3. **Upcoming Membership**: Default start date is `latestUpcomingExpiry + 1 day`; overlapping `[startDate, expiryDate]` against existing `ACTIVE` or `PENDING_PAYMENT` memberships is rejected (`409 Conflict`).
4. **Calendar Duration Semantics**:
   - `MONTHLY`, `QUARTERLY`, `HALF_YEARLY`, `YEARLY` plans use calendar-month addition with month-end clamping and leap-year handling (e.g., `2026-01-31` + 1 month → `2026-02-27` inclusive; `2024-01-31` + 1 month → `2024-02-28` inclusive; `2026-12-11` + 1 month → `2027-01-10` inclusive).
   - `CUSTOM` plans use `durationDays - 1` inclusive day addition.
5. **Suspended / Frozen**: Renewal preserves the financial record without bypassing suspension or restoring biometric access.
6. **History Preservation**: Every renewal creates a new `Membership` document linked via `previousMembershipId`, never overwriting prior membership records.

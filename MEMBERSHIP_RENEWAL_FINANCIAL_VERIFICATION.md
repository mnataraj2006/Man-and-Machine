# Membership Renewal Financial Verification

## Implemented Controls
- **Pricing Snapshot**: Captures `planId`, `planName`, `planType`, `durationDays`, `durationMonths`, `basePrice`, `discountType`, `discountValue`, `discountAmount`, `taxRate`, `taxAmount`, `finalAmount`, and `currency` inside `Membership.pricingSnapshot`.
- **Discounts & Taxes**: Supports `NONE`, `FIXED`, and `PERCENTAGE` discounts (validated `>= 0`, `<= 100%`, `<= membershipFee`, `discountReason` required, restricted to `memberships.override_price` permission). Applies tenant GST from `FinanceConfig.invoiceSettings`.
- **Payment Recording**:
  - `PAID_IN_FULL`: `amountReceived === totalPayable`, generates `Invoice` (`PAID`) + `Payment` (`PAID`) + sequential `Receipt`.
  - `PARTIAL`: `0 < amountReceived < totalPayable`, generates `Invoice` (`PARTIALLY_PAID`) + `Payment` (`PAID`) + sequential `Receipt` + accurate `balanceAmount`.
  - `UNPAID`: `amountReceived === 0`, generates `Invoice` (`PENDING`) and **zero** `Payment` records (never creates fake cash/payment records).
- **Previous Outstanding Balances**: Queried from prior `PENDING` / `PARTIALLY_PAID` invoices and displayed separately from the new renewal fee.
- **Atomic Persistence**: `Membership`, `Invoice`, `Payment`, and `ClientProfile.membershipId` are committed atomically via `runWithOptionalTransaction`.

## Automated Verification
Verified in `npm --prefix backend run test:renewal`:
- 10% discount on ₹4,000 + 18% GST = ₹4,248.00 total payable; ₹2,000.00 partial payment → ₹2,248.00 new balance + ₹600.00 previous balance = ₹2,848.00 total account outstanding.
- Unpaid renewal creates `PENDING` invoice and `0` payment records.

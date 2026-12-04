# Financial Data Verification

See `05_DATA_ACCURACY_REPORT.md` and [financial_calculation_results.json](./financial_calculation_results.json).
`financeService.getFinanceSummary` calculations match independent arithmetic (₹6,000 invoiced, ₹5,000 collected, ₹1,000 pending, ₹1,200 expenses, ₹3,800 net), but `Branch.find({ isActive: true })` at line 799 leaks other tenants' branches (`SEC-FIN-001`).

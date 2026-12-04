# Data Accuracy Report

Tested with deterministic isolated fixture (Tenant A: Invoice A ₹4,000 w/ ₹3,000 paid, Invoice B ₹2,000 w/ ₹2,000 paid, Expense ₹1,200; Tenant B: Invoice C ₹2,500).

| Metric | Expected (Tenant A) | Finance Summary API | Admin Dashboard API | Status |
| :--- | :---: | :---: | :---: | :--- |
| Gross Invoiced | ₹6,000 | ₹6,000 | N/A | **PASS** |
| Confirmed Collections | ₹5,000 | ₹5,000 | ₹3,000 (branch-scoped) | **PASS (Note scope diff)** |
| Outstanding Balance | ₹1,000 | ₹1,000 | **₹0** | **FAIL (`CALC-001`)** |
| Expenses | ₹1,200 | ₹1,200 | N/A | **PASS** |
| Net (Collections - Expenses) | ₹3,800 | ₹3,800 | N/A | **PASS** |
| Active Walk-In Clients | 2 | N/A | **0** | **FAIL (`DATA-003`)** |
| Branch Isolation | 2 Tenant A branches | **3 branches (leaked Tenant B HQ)** | N/A | **FAIL (`SEC-FIN-001`)** |

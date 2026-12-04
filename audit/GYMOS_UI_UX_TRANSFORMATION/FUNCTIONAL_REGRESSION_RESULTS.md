# Functional Regression Results

- **Financial Fixture Preserved**: `/admin/finance` rendered `₹6,000`, `₹5,000`, `₹1,000`, `₹1,200`, and `₹3,800`.
- **WebSocket / Socket.IO**: `0` `404` errors when `initSocketServer` is attached.
- **Role Navigation**: `RECEPTIONIST` does not see `Subscription & Billing` in sidebar (`receptionistBillingHidden: true`).
- **Build**: `npm --prefix frontend run build` passed (`2299` modules in `13.35s`).

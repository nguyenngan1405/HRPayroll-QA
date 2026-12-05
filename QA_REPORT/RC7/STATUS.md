# RC7 — partial, not FINAL
- Schema 013 and standalone migration add a non-destructive production-team JSON index; install.sql regenerated; health checks require migration and index.
- Fresh demo history normalizes attendance using the same demo late rule as payroll, and generates explanations tied to actual level-3 lateness. Existing locked attendance and published payroll are not rewritten.
- Offline suite PASS; late rule 13/13 PASS. Full node test run before new seed test: 211 PASS, 1 FAIL (missing postgres package), 5 SKIP. See logs.
- No live migration, seed, PostgreSQL integration, browser build, deployment, or 200 actual employee reconciliation. No new DOCX synchronization. This is a partial source update only.
- Demo fines are SRS simulation only, not lawful disciplinary wage deductions in production.

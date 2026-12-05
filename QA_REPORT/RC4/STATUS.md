# RC4 – actual execution
- RC3 baseline: 214 Node test entries, 208 pass, 1 missing postgres, 5 skipped.
- RC4: 215 entries, 209 pass, 1 missing postgres, 5 skipped. Embedded SRS 55/55 and RBAC regression 88/88; not additive.
- Policy config UI added for existing accountant/HR permission; legal verification sends evidence fields. Config versions inherit existing fields, transaction/anchor lock, audit and approved/published payroll date guard. Mock test covers permissions, invalid values, inheritance, concurrent versions and historical guard. Real transaction not verified.
- API client handles network failure and message fallback. No blanket suppression of HTTP errors.
- TypeScript transpilation syntax check of two edited files passed; full build blocked by missing dependencies. Offline npm install attempted for root/frontend/browser; cache missing. Netlify local check blocked. No live deployment or real HTTP gateway 502 test.
- Mutation run timed out after 19 killed, zero observed survivors; incomplete, no final mutation score. Full coverage, 319 manual cases, live database, Playwright and 200 employee database reconciliation not verified. Earlier QA logs are historical, not RC4 evidence.
- Existing HR config permission retained. UI limits ordinary OT year to 200; special regime not exposed. No change to statutory rates or demo credentials. Three DOCX not revised in this iteration.

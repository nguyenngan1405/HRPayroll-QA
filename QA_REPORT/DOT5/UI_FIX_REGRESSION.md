# UI-FIX regression – latest RC1

| ID | Root cause | Change | Retest evidence |
|---|---|---|---|
| UI-FIX-01 | Header search only reacted to Enter and did not expose a submit control or URL-driven employee filter initialization | Added labelled search form + submit button; Employees initializes `q` from URL | Static source retest: implemented; live browser retest BLOCKED pending frontend dependencies |
| UI-FIX-02 | HR lacked the personal schedule branch; `/shifts/schedule` was limited to worker/office_staff | Added HR to personal schedule branch while retaining HR’s management APIs | Backend syntax PASS; live PostgreSQL/API retest BLOCKED pending dependency/database environment |
| UI-FIX-03 | Personal attendance rendered management filters and lock-period card | Hides filters/export and period-lock section for office_staff/worker; keeps personal data query scoped | Static source retest: implemented; live browser retest BLOCKED |
| UI-FIX-04 | New-request controls had no visible field labels | Added labels and aria-labels for request type, start date, end date, reason, and explanation type | Static source retest: implemented; live browser retest BLOCKED |
| UI-FIX-05 | Admin dashboard duplicated role/account destinations | Removed duplicate dashboard tile and retained account management + personal profile actions | Static source retest: implemented; live browser retest BLOCKED |

No test was weakened, deleted, or changed to force a PASS. The existing demo credentials/PINs were not changed.

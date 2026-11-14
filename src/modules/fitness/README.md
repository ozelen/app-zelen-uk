# Fitness module

Owned by the Fitness agent team. Edit only this folder. Knowledge space: vault `clients/zelen.uk/fit.zelen.uk/`.

- Backend: **FitHub** (fit.zelen.uk, Django + Postgres on the NAS, repo `ozelen/fithub`) is the system of record for ingredients, meals, the plan and Open Food Facts. This module keeps no nutrition tables.
- `routes.ts` — `/api/modules/fitness/fit/<path>` proxies FitHub's `/api/<path>` as the signed-in user (allow-list: `nutrition/ingredients`, `nutrition/records`, `facts/products`, `plan/today`); Home card; agent tools `fit_today`, `fit_meals_today`.
- `Panel.tsx` — day totals against targets, barcode scan or typed code into a personal ingredient, manual label entry when Open Food Facts has no data, meal composer in grams, today's meals (repeat, delete), planned meals (mark eaten).
- `Scanner.tsx` — camera reader; native `BarcodeDetector`, ZXing ponyfill (`barcode-detector`) on iOS.
- Var `FIT_URL`. FitHub needs `APP_JWT_PUBLIC_KEY` (same key as fin) and audience `fit`.

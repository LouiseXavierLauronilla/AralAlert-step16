# Team contract: who owns which files, and what a prediction saves

Three people work in parallel. Each owner adds or replaces **only the files listed for them**.
Everything shared (page routes, the menu, the API routers, the database migrations) is already wired,
so merging is just copying files.

## Already wired (do not edit these to add your feature)

| Shared file                       | What it already does                                                                           |
| --------------------------------- | ---------------------------------------------------------------------------------------------- |
| `src/routes/pages.js`             | Page routes: `/adviser/dashboard`, `/adviser/import`, `/adviser/students/:id`, `/model-report` |
| `public/js/layout.js`             | Menus: adviser = Dashboard, Import, Model report. Admin = Dashboard, Users, Model report       |
| `src/routes/api/adviser/index.js` | Mounts the adviser routers behind the adviser login and role check                             |
| `src/routes/api/index.js`         | Mounts `/api/adviser/*` and `/api/model/*` (adviser and admin)                                 |
| `src/app.js`                      | Passes `pool`, `users`, `audit`, `models` to the routers as `deps`                             |

## Owners and files

| Owner         | Replace or add these files                                                                                                                                                                                                                                             |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Leader (done) | `src/import/*`, `src/services/{scoring,recommendations,class-import,predictions,models}.js`, `src/ml/explain.js`, `src/routes/api/adviser/import.js`, `public/adviser/import.html`, `public/js/pages/adviser-import.js`, `demo/*`                                      |
| Member 2      | `src/routes/api/adviser/worklist.js`, `src/routes/api/adviser/students.js`, `src/routes/api/model-report.js`, `public/adviser/dashboard.html`, `public/adviser/student.html`, `public/model-report.html`, plus new `public/js/pages/*.js` and `public/css/pages/*.css` |
| Member 3      | `src/routes/api/adviser/followups.js`, and the follow-up section on the student page (a separate file, for example `public/js/pages/student-followups.js`, which Member 2 loads from `student.html`)                                                                   |

Each stub file already exports the router factory the aggregator calls
(`createWorklistRouter`, `createStudentsRouter`, `createFollowupsRouter`, `createModelReportRouter`).
Keep the export name and fill in the routes.

Migrations: the Leader used `0002`. If you need one, Member 2 uses `0003_*.sql` and Member 3 uses `0004_*.sql`.

## What a prediction saves

One row in `predictions` per student per upload (earlier weeks stay):

| Column                                                                    | Value                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `risk_level`                                                              | `'Excellent'`, `'Good'`, `'Average'` or `'At-Risk'`                                                                                                                                                                      |
| `probabilities`                                                           | `{"Excellent":0.05,"Good":0.1,"Average":0.2,"At-Risk":0.65}`; shares that add up to 1                                                                                                                                    |
| `top_factors`                                                             | Up to 3 of `{feature, label, value, reference, direction, text}`. `direction` is `'worse'` (for At-Risk and Average students) or `'better'` (for Good and Excellent). `text` is a ready sentence. The list can be empty. |
| `recommendations`                                                         | 1 to 3 of `{feature, text, interventionType}`. `feature` is `null` for a general action. The first one is the main suggestion.                                                                                           |
| `low_confidence`                                                          | `true` when the midterm grade was blank                                                                                                                                                                                  |
| `record_id`, `student_id`, `model_version_id`, `created_by`, `created_at` | As named                                                                                                                                                                                                                 |

`interventionType` is one of: `meeting`, `attendance check`, `tutoring`, `extra practice`,
`missing work`, `study plan`, `guidance referral`, `class participation`, `monitoring`.
Member 3 can use it to prefill the type of a follow-up (`interventions.type`).

### The latest prediction for each student (what the worklist shows)

```sql
SELECT DISTINCT ON (p.student_id) p.*, s.student_no, s.first_name, s.last_name, s.section_id
FROM predictions p
JOIN students s ON s.id = p.student_id
JOIN sections sec ON sec.id = s.section_id
WHERE sec.adviser_id = $1
ORDER BY p.student_id, p.created_at DESC, p.id DESC;
```

Sort the result in code or wrap it: At-Risk first, then Average, Good, Excellent; inside a level, the
higher `probabilities->>'At-Risk'` first. Only show students of the signed-in adviser (`req.user.id`).

## Rules everyone follows

- Pages and routes under `/api/adviser` are for advisers only. The router already checks it. Do not skip it.
- Use `parseBody` with zod for every request body, `AppError` for errors, and `el()` / `textContent` (never `innerHTML`) in pages.
- Every write route needs the CSRF header; `public/js/api.js` adds it for you.
- Never commit real student records. The folder `private-data/` is ignored by Git.
- Demo data is made up: `npm run seed`, and the files in `demo/`.

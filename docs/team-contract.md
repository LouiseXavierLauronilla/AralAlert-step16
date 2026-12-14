# Team contract: who owns which files, and what a prediction saves

Two students share the work. It is split into three parts (Part 1, Part 2 and Part 3) so each part
lives in separate files and can be built at the same time. Each part adds or replaces **only the files
listed for it**. Everything shared (page routes, the menu, the API routers, the database migrations)
is wired once, so putting the parts together is just copying files.

## Already wired (do not edit these to add your feature)

| Shared file                       | What it already does                                                                           |
| --------------------------------- | ---------------------------------------------------------------------------------------------- |
| `src/routes/pages.js`             | Page routes: `/adviser/dashboard`, `/adviser/import`, `/adviser/students/:id`, `/model-report` |
| `public/js/layout.js`             | Menus: adviser = Dashboard, Import, Model report. Admin = Dashboard, Users, Model report       |
| `src/routes/api/adviser/index.js` | Mounts the adviser routers behind the adviser login and role check                             |
| `src/routes/api/index.js`         | Mounts `/api/adviser/*` and `/api/model/*` (adviser and admin)                                 |
| `src/app.js`                      | Passes `pool`, `users`, `audit`, `models` to the routers as `deps`                             |

## Parts and files

| Part                                         | Files                                                                                                                                                                                                                                                              |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Part 1: import and scoring                   | `src/import/*`, `src/services/{scoring,recommendations,class-import,predictions,models}.js`, `src/ml/explain.js`, `src/routes/api/adviser/import.js`, `public/adviser/import.html`, `public/js/pages/adviser-import.js`, `demo/*`                                  |
| Part 2: worklist, student page, model report | `src/routes/api/adviser/worklist.js`, `src/routes/api/adviser/students.js`, `src/routes/api/model-report.js`, `public/adviser/dashboard.html`, `public/adviser/student.html`, `public/model-report.html`, plus `public/js/pages/*.js` and `public/css/pages/*.css` |
| Part 3: follow-up log                        | `src/routes/api/adviser/followups.js`, `src/routes/api/adviser/own-student.js`, and the follow-up section on the student page: `public/js/pages/student-followups.js` and `public/css/pages/student-followups.css`, loaded from `student.html`                     |

The follow-up section sits in `<section id="follow-ups">` on the student page, and `student.html`
loads `student-followups.js` next to `adviser-student.js`.

The routers keep the export names that `src/routes/api/adviser/index.js` and `src/routes/api/index.js`
call (`createWorklistRouter`, `createStudentsRouter`, `createFollowupsRouter`, `createModelReportRouter`).

Migrations: Part 1 used `0002`. `0003` and `0004` were kept free for Part 2 and Part 3 if they needed a
change to the database.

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
The follow-up log can use it to prefill the type of a follow-up (`interventions.type`).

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

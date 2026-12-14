# AralAlert

An early-warning web system that predicts the end-of-term academic risk of Filipino college
students on the 1.00–5.00 grading scale. The AI is a Random Forest model that we train ourselves
and that runs inside our own Node.js server: no external AI API and no chatbot.

Final project for Applications Development and Emerging Technologies (Track A: Web Development +
AI). The full user guide comes after v1.0; this README covers running the project and the model.

## Run it locally

You need Node.js 24 LTS (22.22 or newer also works), Git, and a connection string for your own
Neon dev branch (ask Leo; never post it in the repo or the GC).

```bash
git clone https://github.com/leonardmori123-lang/AralAlert-FinalProject.git
cd AralAlert-FinalProject
npm install
cp .env.example .env    # then put your Neon dev branch URL in DATABASE_URL
npm run db:migrate      # creates the tables (safe to run again)
npm run seed            # admin account, demo accounts, 80 made-up students, model v1 (safe to run again)
npm run dev             # http://localhost:3000
```

Set `ADMIN_INITIAL_PASSWORD` in `.env` before `npm run seed` (10 or more characters). Sign in as
`admin@aralalert.test` with it; the system asks you to choose a new password straight away.

### Demo accounts

`npm run seed` also makes these accounts, so every role can be tried. Their password is
`DEMO_PASSWORD` from `.env`, or `AralAlert-Demo-2026` if you leave it out. The students are made
up; no real grades are used. Use `npm run seed -- --no-demo` to skip them, and deactivate them
under Admin > Users when the demo is over.

The password is only set when an account is created. If the demo accounts already exist and you
want your own `DEMO_PASSWORD` on them, run `npm run seed -- --reset-demo-passwords`. It also signs
those accounts out. It never touches the admin account.

| Email                     | Role    | What you see                                      |
| ------------------------- | ------- | ------------------------------------------------- |
| `admin@aralalert.test`    | Admin   | Users page (create, edit, deactivate, reset)      |
| `adviser@aralalert.test`  | Adviser | Sections BSIT-3A and BSIT-3B                      |
| `adviser2@aralalert.test` | Adviser | Section BSCS-2A                                   |
| `student@aralalert.test`  | Student | Juan Dela Cruz, a student the model rates At-Risk |

For `DATABASE_URL` use the **direct** Neon connection string (the one without `-pooler` in the host).

## Database

The data lives in PostgreSQL (Neon online, any PostgreSQL 16 on your own computer). We use the
plain `pg` driver and write SQL ourselves. Nobody edits tables by hand: every change is a new file
in `db/migrations/` named like `0002_add_something.sql`, and `npm run db:migrate` applies the files
that have not run yet. A file that was already applied must never be edited; the runner refuses to
continue if it was.

Tests that need a database read `TEST_DATABASE_URL` from `.env`. They work only inside a schema
called `aralalert_test`, which they drop and rebuild, so your real tables are never touched. Use a
scratch database or a separate Neon branch for it. Without `TEST_DATABASE_URL`, those tests are
skipped (with a warning) and the rest still run; CI always runs them against a PostgreSQL 16
service.

## Commands

| Command                 | What it does                                                         |
| ----------------------- | -------------------------------------------------------------------- |
| `npm run dev`           | Starts the server and restarts it when a file changes                |
| `npm start`             | Starts the server the way Render does                                |
| `npm test`              | Runs the unit and integration tests with coverage                    |
| `npm run lint`          | Runs ESLint, Stylelint and html-validate                             |
| `npm run format`        | Formats the code with Prettier (CI fails if a file isn't formatted)  |
| `npm run generate-data` | Makes `data/synthetic-v1.csv` (2,000 synthetic students, fixed seed) |
| `npm run train`         | Trains the model, prints the report, saves `models/model-v1.json`    |
| `npm run predict`       | Predicts one student from the command line (see "Try the model")     |
| `npm run validate-uci`  | Cross-checks the model on the public UCI dataset (see below)         |
| `npm run db:migrate`    | Applies the SQL files in `db/migrations/` that have not run yet      |
| `npm run seed`          | Adds the admin, demo accounts, 80 made-up students and model v1      |

## The AI model

AralAlert predicts each student's end-of-term risk level (Excellent, Good, Average or At-Risk) from
eight values: attendance, weekly study hours, prelim grade, midterm grade (optional early in the
term), quiz average, activity average, previous semester GWA and participation. Grade bands live in
`src/ml/config.js`.

Everything in `src/ml/` is our own code, with no AI library and no outside AI service:

| File               | What it does                                                                   |
| ------------------ | ------------------------------------------------------------------------------ |
| `tree.js`          | CART decision tree: picks the cut that lowers Gini impurity the most           |
| `forest.js`        | Random Forest: bootstrap samples, random features per split, majority vote     |
| `logistic.js`      | Softmax Logistic Regression, the baseline the forest has to beat               |
| `preprocessing.js` | Duplicates, median fill, IQR outlier caps, standardization                     |
| `metrics.js`       | Stratified split and k-fold, precision, recall, F1, confusion matrix           |
| `importance.js`    | Permutation feature importance                                                 |
| `trainer.js`       | The whole pipeline: cross-validated grid search, threshold tuning, test report |
| `predictor.js`     | Loads a model file and predicts one student                                    |

`npm run train` runs 5-fold cross-validation over 12 forest settings (about a minute and a half),
then scores the chosen forest and the baseline on a 20% test set that training never sees. Add
`-- --reuse models/model-v1.json` to skip the grid search and reuse that model's settings. The
server loads `models/model-v1.json` at startup and refuses to start without it.

Results for model v1 (full report in `models/model-v1.report.txt`):

| Score                             | Random Forest | Baseline | Target |
| --------------------------------- | ------------- | -------- | ------ |
| Macro F1, 5-fold cross-validation | 0.816 ± 0.018 | 0.816    |        |
| Macro F1, test set                | 0.798         | 0.786    | 0.80   |
| At-Risk recall, test set          | 0.838         | 0.857    | 0.85   |
| At-Risk recall, cross-validation  | 0.893         |          | 0.85   |

The test scores are just under the targets while cross-validation is above them. The test set has
105 At-Risk students, so the 0.012 recall gap is about one student. We did not retune on the test
set to close it, since that would make the test score meaningless. Prelim and midterm grades are by
far the strongest signals. The forest beats the baseline on macro F1 by only 0.012, and the
baseline has slightly higher At-Risk recall on the test set; we report both as they are.

**UCI cross-check.** Download "Student Performance" from
[UCI](https://archive.ics.uci.edu/dataset/320/student+performance) (CC BY 4.0), put
`student-mat.csv` in `data/uci/`, and run `npm run validate-uci`. The mapping is explained at the
top of `scripts/validate-uci.js`.

## Try the model

No login or database is needed. Give the model one student's numbers and it prints the risk level
and a probability for each level:

```bash
npm run predict -- --example weak
npm run predict -- --example strong --attendance_rate 70
npm run predict -- --example no-midterm
```

Change any of the eight values with a flag (`--attendance_rate`, `--study_hours_week`,
`--prelim_grade`, `--midterm_grade`, `--quiz_avg`, `--activity_avg`, `--prev_gwa`,
`--participation`). Use `--midterm_grade none` for a student who has not had midterms yet.

## How we work

- `main` always works and is what Render deploys. Changes come in through pull requests only.
- Branches: `feat/<name>` or `fix/<name>`. Commits: `feat: …`, `fix: …`, `test: …`, `chore: …`.
- Every pull request needs a green CI run and a review from the other member before merging.
- Run `npm run lint`, `npm run format` and `npm test` before you push.

## Deployment

`render.yaml` is a Render Blueprint: one free web service in Singapore that deploys from `main`.
In Render, create the service from the Blueprint and enter `DATABASE_URL` and
`ADMIN_INITIAL_PASSWORD` in the dashboard. `SESSION_SECRET` is generated by Render. Every deploy
runs `npm run db:migrate` during the build, so the tables are always up to date.

After the first deploy, check which visitor address the app sees. Sign in once, then run
`SELECT ip_address FROM audit_logs ORDER BY id DESC LIMIT 3;` in the Neon SQL editor. It should be
your own public address. If it is an internal one (for example starting with `10.`), Render has more
than one proxy in front of the app: set `TRUST_PROXY` to that number in the Render dashboard. Leave
it at `1` otherwise. Never set it higher than the real number, because the extra hops can be
written by the visitor.

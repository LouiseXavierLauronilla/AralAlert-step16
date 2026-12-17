# AralAlert

An early-warning web system that predicts the end-of-term academic risk of Filipino college
students on the 1.00–5.00 grading scale. The AI is a Random Forest model that we train ourselves
and that runs inside our own Node.js server: no external AI API and no chatbot.

Final project for Applications Development and Emerging Technologies (Track A: Web Development +
AI).

- **Running system:** `PASTE THE HTTPS LINK HERE BEFORE YOU SUBMIT`
- **User guide with screenshots:** [docs/user-guide.md](docs/user-guide.md)
- **Demo script and likely questions:** [docs/demo-script.md](docs/demo-script.md)
- **Model report (in the app):** sign in, then open **Model report**
- **Back-test (in the app):** sign in as an adviser or admin, then open **Back-test**

## Try it online (for the instructor)

1. Open the link above. It must start with `https://`.
2. Sign in as `adviser@aralalert.test` with the demo password the team gave you.
3. Choose **Import**, type the section code `BSIT-3C`, program `BSIT`, year level 3rd year, and
   upload `demo/BSIT-3C-week1.csv` from this repository. (`demo/BSIT-3C-week1-one-wrong-row.csv`
   shows the error report; `demo/BSIT-3C-week2.csv` is the next week's update.)
4. Open the worklist, then a student, then the model report.

Nothing needs to be installed. All students in the demo files are made up.

## Setup requirements

**Software:** Node.js 22.22 or newer (24 LTS is what CI uses), npm, Git, and a PostgreSQL database
(Neon online, or PostgreSQL 16 on your own computer). To show the app online from a laptop you also
need [`cloudflared`](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/).
No GPU, no Python and no AI service account.

**Environment variables.** Copy `.env.example` to `.env` and fill it in. `.env` is ignored by Git.
The values below are placeholders; never put real ones in `.env.example`, which is public.

| Variable                 | Needed        | What it is                                                                       |
| ------------------------ | ------------- | -------------------------------------------------------------------------------- |
| `DATABASE_URL`           | Always        | Direct PostgreSQL connection string (Neon: the host without `-pooler`)           |
| `SESSION_SECRET`         | In production | 32+ random characters that sign the sign-in cookie                               |
| `ADMIN_INITIAL_PASSWORD` | First `seed`  | Starting password of the admin account, 10+ characters; changed at first sign-in |
| `ADMIN_EMAIL`            | Optional      | Admin email, default `admin@aralalert.test`                                      |
| `DEMO_PASSWORD`          | Optional      | Password of the three demo accounts, 10+ characters                              |
| `NODE_ENV`               | Optional      | `development` (default) for http://localhost, `production` for https hosting     |
| `PORT`                   | Optional      | Port the server listens on, default `3000`                                       |
| `BCRYPT_COST`            | Optional      | Password hashing cost, default `12`                                              |
| `TRUST_PROXY`            | Optional      | Number of proxies in front of the app, default `1`                               |
| `TEST_DATABASE_URL`      | Tests only    | A scratch database; tests only touch the schema `aralalert_test`                 |

**Ports:** the server uses `PORT` (3000 by default) and PostgreSQL uses 5432 on your own computer.
The Cloudflare tunnel only makes an outgoing connection, so no router or firewall setting changes.

**Login accounts:** see [Demo accounts](#demo-accounts) below.

## Run it on your computer

```bash
git clone https://github.com/leonardmori123-lang/AralAlert-FinalProject.git
cd AralAlert-FinalProject
npm install
cp .env.example .env    # Windows PowerShell: Copy-Item .env.example .env
# edit .env: DATABASE_URL, SESSION_SECRET, ADMIN_INITIAL_PASSWORD (keep NODE_ENV=development)
npm run db:migrate      # creates the tables (safe to run again)
npm run seed            # admin, demo accounts, 80 made-up students, model v3 (safe to run again)
npm run dev             # http://localhost:3000
```

Sign in as `admin@aralalert.test` with `ADMIN_INITIAL_PASSWORD`; the system asks you to choose a new
password straight away. Sign in as `adviser@aralalert.test` to use the main features.

### Demo accounts

`npm run seed` also makes these accounts, so every role can be tried. Their password is
`DEMO_PASSWORD` from `.env`, or `AralAlert-Demo-2026` if you leave it out. The students are made
up; no real grades are used. Use `npm run seed -- --no-demo` to skip them, and deactivate them
under Admin > Users when the demo is over.

The password is only set when an account is created. If the demo accounts already exist and you
want your own `DEMO_PASSWORD` on them, run `npm run seed -- --reset-demo-passwords`. It also signs
those accounts out. It never touches the admin account.

| Email                     | Role    | What you see                                       |
| ------------------------- | ------- | -------------------------------------------------- |
| `admin@aralalert.test`    | Admin   | Users page (create, edit, deactivate, reset)       |
| `adviser@aralalert.test`  | Adviser | Sections BSIT-3A and BSIT-3B                       |
| `adviser2@aralalert.test` | Adviser | Section BSCS-2A                                    |
| `student@aralalert.test`  | Student | A "My status" page (a placeholder in this version) |

### Show it online with a Cloudflare tunnel

Until the app is on Render, a laptop can serve it to anyone with a link. Sign-in cookies are
`secure` in production mode, so the page must be opened over `https`, which the tunnel provides.

1. In `.env` set `NODE_ENV=production` and a real `SESSION_SECRET` (32+ characters).
2. Start the server: `node --env-file=.env src/server.js` (`npm start` does not read `.env`).
3. In a second terminal: `cloudflared tunnel --url http://localhost:3000`
4. Copy the `https://….trycloudflare.com` link it prints. It changes every time you start it.

Opening `http://localhost:3000` in production mode shows "The page is out of date". That is the
secure cookie doing its job. For work on your own computer, use `NODE_ENV=development`.

## Libraries, frameworks and AI model

**AI model.** A Random Forest classifier written by us in `src/ml/` (no AI library, no outside
service). Input: eight class-record values. Output: a risk level (Excellent, Good, Average or
At-Risk) and a probability for each level. The trained model is the file `models/model-v3.json`,
which the server loads at startup. A Logistic Regression written by us is the baseline it is
compared with.

**Runtime libraries** (`dependencies` in `package.json`):

| Library            | Used for                                                            |
| ------------------ | ------------------------------------------------------------------- |
| Express 5          | Web server and the JSON API                                         |
| express-session    | Sign-in sessions                                                    |
| connect-pg-simple  | Stores sessions in PostgreSQL so a restart does not sign people out |
| bcryptjs           | Hashing passwords (cost 12)                                         |
| helmet             | Security headers, including a Content Security Policy               |
| express-rate-limit | Slows down repeated failed sign-ins                                 |
| zod                | Checking every request body                                         |
| csv-parse          | Reading the adviser's CSV file                                      |
| pg                 | PostgreSQL driver (we write the SQL ourselves)                      |

**Development tools:** Vitest with V8 coverage and Supertest (tests), ESLint, Stylelint and
html-validate (lint), Prettier (formatting).

**Front end:** plain HTML, CSS and browser JavaScript modules. No framework and no build step. The
font is Atkinson Hyperlegible Next (SIL Open Font License, `public/fonts/OFL.txt`).

**Platforms:** Node.js, PostgreSQL on [Neon](https://neon.tech), [Render](https://render.com)
(`render.yaml`), Cloudflare quick tunnel (`cloudflared`), GitHub and GitHub Actions (CI runs lint,
formatting and all tests on every push).

## Security

- Secrets (`DATABASE_URL`, `SESSION_SECRET`, passwords) live only in environment variables or the
  Render dashboard. `.env` is ignored by Git and `.env.example` holds placeholders only.
- Passwords are hashed with bcrypt. The sign-in cookie is `HttpOnly`, `SameSite=Lax` and `Secure`
  in production, and a session ends after 30 idle minutes.
- Every change request carries a CSRF token tied to the session. Request bodies are checked with
  zod. SQL uses parameters only.
- Failed sign-ins are rate limited. Sign-ins, password changes, account changes, imports and
  follow-up notes are written to an audit log.
- Roles are enforced on the server: an adviser can only open their own sections and students.
- No real student records are in this repository, and `private-data/` is ignored by Git. All demo
  data is made up. The AI never sends data to anyone: prediction runs inside our own server.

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

| Command                       | What it does                                                                      |
| ----------------------------- | --------------------------------------------------------------------------------- |
| `npm run dev`                 | Starts the server and restarts it when a file changes                             |
| `npm start`                   | Starts the server the way Render does (does not read `.env`)                      |
| `npm test`                    | Runs the unit and integration tests with coverage                                 |
| `npm run lint`                | Runs ESLint, Stylelint and html-validate                                          |
| `npm run format`              | Formats the code with Prettier (CI fails if a file isn't formatted)               |
| `npm run generate-data`       | Makes `data/synthetic-cc316-v2.csv` (2,000 made-up CC 316 students)               |
| `npm run generate-past-class` | Makes `demo/past-class-backtest.csv`, 120 made-up past students with final grades |
| `npm run train`               | Trains model v3, prints the report, saves `models/model-v3.json`                  |
| `npm run predict`             | Predicts one student from the command line (see "Try the model")                  |
| `npm run validate-uci`        | Cross-checks the model on the public UCI dataset (see below)                      |
| `npm run db:migrate`          | Applies the SQL files in `db/migrations/` that have not run yet                   |
| `npm run seed`                | Adds the admin, demo accounts, 80 made-up students and model v3                   |

## The AI model

AralAlert predicts each student's end-of-term risk level (Excellent, Good, Average or At-Risk) from
eight values: attendance, weekly study hours, early-term grade, midterm grade (optional early in the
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
`-- --reuse models/model-v3.json` to skip the grid search and reuse that model's settings. The
server loads `models/model-v3.json` at startup and refuses to start without it.

Results for model v1 (full report in `models/model-v1.report.txt`):

| Score                             | Random Forest | Baseline | Target |
| --------------------------------- | ------------- | -------- | ------ |
| Macro F1, 5-fold cross-validation | 0.816 ± 0.018 | 0.816    |        |
| Macro F1, test set                | 0.798         | 0.786    | 0.80   |
| At-Risk recall, test set          | 0.838         | 0.857    | 0.85   |
| At-Risk recall, cross-validation  | 0.893         |          | 0.85   |

The test scores are just under the targets while cross-validation is above them. The test set has
105 At-Risk students, so the 0.012 recall gap is about one student. We did not retune on the test
set to close it, since that would make the test score meaningless. Early-term and midterm grades are by
far the strongest signals. The forest beats the baseline on macro F1 by only 0.012, and the
baseline has slightly higher At-Risk recall on the test set; we report both as they are.

### Revision in progress: model v3 for one subject

Our teacher asked us to build the system for one subject instead of a general class. Model v3 is
for **CC 316 Applications Development and Emerging Technologies** (a lecture subject). The subject,
its grading parts, the percentage-to-grade table and the assumed mix of grades are in
`src/ml/subject.js`, and the model file records them. The grading system is a **sample** we made up, modeled
on lecture-subject grading. It is not CTU's official grading rules, and the report pages say so.

`npm run generate-data` builds each made-up student from a final percentage, splits it into the
four grading parts (quizzes 30%, recitation 20%, projects 10%, term exam 40%), and derives the
eight inputs from the parts and the final percentage. The label comes from the transmutation table, not from a formula
over the inputs. The "prelim grade" input is now the **early-term grade**: the running grade from
quizzes, recitation and projects recorded before the midterm exam.

Results for model v3 on the made-up CC 316 data (`models/model-v3.report.txt`): macro F1 0.870 and
At-Risk recall 0.879 on the test set, accuracy 86.5%, against 0.852 macro F1 for the baseline. These
numbers come from invented students, so they show the pipeline works. They do not say how well the
system would do on a real class. The running app uses model v3; running `npm run seed` once on a database that has an older model makes v3 the active model.

**Back-test.** The **Back-test** page answers "how would the model have done on a past class?"
An adviser or admin uploads a CSV with the eight inputs and each student's real `final_grade`
(`demo/past-class-backtest.csv` is a made-up example; names and student numbers are not needed). The
model scores the inputs, the final grades become risk levels with the same table the model was trained
on, and the page shows the confusion matrix, accuracy, macro F1 and At-Risk recall for that class,
checked against the matrix the same way the Model report is. It is calculated in memory and never
saved; the audit log keeps only the number of students. When an adviser gives written permission
for anonymized records, this is how real reliability can be shown without retraining.

**UCI cross-check.** Download "Student Performance" from
[UCI](https://archive.ics.uci.edu/dataset/320/student+performance) (CC BY 4.0), put
`student-mat.csv` in `data/uci/`, and run `npm run validate-uci`. The mapping is explained at the
top of `scripts/validate-uci.js`.

### Why a Random Forest

We chose it because it suits this data and because we can compare it with a simpler model:

- The inputs are a mix of percentages, grades and ratings, and a forest needs no special scaling.
- One decision tree memorizes its training data. A forest averages many trees, each trained on a
  different sample, which steadies the answer.
- It gives a probability for each risk level and a measure of which inputs it uses, which is what
  the "What sets this student apart" list builds on.
- We checked it against Logistic Regression on the same test set instead of assuming it is better:
  macro F1 0.798 against 0.786. The gap is small, and we say so on the model report page.

Published studies point the same way, with limits. Yağcı (2022) compared six algorithms on 1,854
university students and found Random Forest tied for the best accuracy (0.746) with a neural
network, ahead of Logistic Regression (0.717). Nugraha et al. (2026) used the public UCI Student
Performance data (649 students) for pass/fail and found Random Forest at 0.926 against 0.917 for a
decision tree and 0.892 for Logistic Regression, a difference with the decision tree that was not
statistically significant. Sombat et al. (2024) used a Random Forest on 1,336 students in four
majors and reported F1 scores between 84 and 88. These studies use other students, other inputs and
other targets than ours, so they support the choice of method; they do not say how accurate
AralAlert is.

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

## Limits we know about

- The model was trained on 2,000 computer-generated records. Its scores show how well it learned
  those records, not how well it predicts real CTU students. The model report page says so too.
- The reasons shown for a student are differences from a typical Good student, not causes.
- Suggested actions are fixed rules written by us, not something the AI learned.
- Importing is all or nothing, one section per file, up to 500 rows and 1 MB.
- The student account only has a placeholder page. Admins manage accounts but do not import records.
- Student names in the demo are pseudonyms. Before any real records are used, they need the
  adviser's written permission and a stronger demo password; real files belong in `private-data/`.

## How this was built

We used an AI coding assistant (Claude) to help write and review parts of the code and the
documentation. We run everything ourselves, check it with the automated tests, and can explain every
part. The Random Forest, the Logistic Regression and the training pipeline are our own code, and no
AI service is called while the system runs.

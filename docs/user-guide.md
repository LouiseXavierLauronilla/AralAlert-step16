# AralAlert user guide

AralAlert helps a college adviser see which students may fail this term, while there is still time
to help. The adviser uploads a CSV of class records once a week. AralAlert scores every student as
**Excellent**, **Good**, **Average** or **At-Risk**, names the inputs that set the student apart,
and suggests what the adviser can do next. All records in this guide are made up.

> **Link to the running system:** `PASTE THE HTTPS LINK HERE BEFORE YOU SUBMIT`
> (the Cloudflare tunnel link on demo day, or the Render link once it is hosted).

## 1. Sign in

Open the link. The sign-in page asks for an email and a password.

![Sign-in page](screenshots/01-sign-in.png)

These demo accounts exist after `npm run seed`. They use made-up people.

| Email                     | Password                                    | Role    |
| ------------------------- | ------------------------------------------- | ------- |
| `adviser@aralalert.test`  | the demo password                           | Adviser |
| `adviser2@aralalert.test` | the demo password                           | Adviser |
| `student@aralalert.test`  | the demo password                           | Student |
| `admin@aralalert.test`    | the team's admin password (not in the repo) | Admin   |

The demo password is the `DEMO_PASSWORD` value in `.env`. The example value in `.env.example` is
only for these made-up accounts. The admin password is never written in this repository. After five
wrong tries from one address, wait a minute. You are signed out after 30 minutes without any
activity.

## 2. Adviser: import a class

An adviser only ever sees their own sections and students.

1. Choose **Import** in the top bar.
2. **Section code**: type the section, for example `BSIT-3C`. If the section already exists,
   pick it from the list.
3. **Program** and **Year level** are only needed the first time you use a new section code.
4. **Class records (CSV file)**: choose the file. **Download the CSV template** (top right) gives
   you a file with the right columns.
5. Press **Import and score**.

The CSV has one row per student:

| Column                                  | Meaning                                  | Allowed values         |
| --------------------------------------- | ---------------------------------------- | ---------------------- |
| `student_no`, `first_name`, `last_name` | Who the student is (pseudonyms are fine) | text                   |
| `attendance_rate`                       | Share of classes attended                | 0 to 100               |
| `study_hours_week`                      | Self-reported study hours a week         | 0 to 40                |
| `prelim_grade`                          | Prelim grade, 1.00 is best               | 1 to 5                 |
| `midterm_grade`                         | Midterm grade, **may be blank**          | 1 to 5                 |
| `quiz_avg`, `activity_avg`              | Average scores                           | 0 to 100               |
| `prev_gwa`                              | Previous semester GWA                    | 1 to 5                 |
| `participation`                         | Class participation rating               | 1 to 10 (whole number) |

**If any row is wrong, nothing is saved.** AralAlert lists each problem by line and column, so you
fix the file once and upload it again.

![Import with one wrong row: nothing saved, the problem is listed](screenshots/02-import-problem.png)

When the file is clean, every student is scored and the result is a count per risk level. A student
with no midterm grade yet is still scored, and the page says that those results are less certain.

![Import finished: 30 students scored](screenshots/03-import-scored.png)

**Weekly updates.** Upload the same section again next week with the new numbers. Students are
matched by `student_no`: their records are updated, new students are added, and each student gets a
new result. The earlier results stay on the student's page as history.

## 3. Adviser: read the worklist

**Open the worklist** (or **Dashboard** in the top bar). Students who need help come first: At-Risk,
then Average, then Good, then Excellent. Use **Section** to look at one class. The coloured counts
at the top say how many students are at each level.

![Worklist, sorted by risk](screenshots/04-worklist.png)

## 4. Adviser: open a student

Press a student's name. The page shows:

- **Latest result**: the risk level and how likely the model thinks each level is.
- **What sets this student apart**: up to three inputs where the student differs most from a typical
  Good student. These are comparisons, not causes. A student who is doing well sees strengths
  instead of concerns.
- **Suggested actions**: fixed advice for the adviser, matched to the risk level and to those inputs.
  The adviser decides what to do.
- **This term's records** and **Earlier weeks**.
- **Follow-ups**: write a note about what you did, set a status (Open, In progress or Done) and an
  optional follow-up date. Notes are saved with your name and the date.

![A student page](screenshots/05-student.png)

## 5. Anyone signed in: model report

**Model report** explains how the AI was trained and how well it did: the training data, the test
scores next to a simple baseline, the confusion matrix, and which inputs matter most. The page also
says what we do **not** claim. The model was trained on computer-generated records, so its scores do
not show how well it predicts real students.

![Model report](screenshots/06-model-report.png)

## 6. Admin: manage accounts

The admin signs in once with the initial password and is asked to choose a new one straight away.
**Users** lets the admin search accounts, create new ones, edit them, deactivate them and reset a
password.

![Users page](screenshots/09-admin-users.png)

## 7. Student

The student account can sign in and see a **My status** page. It is a placeholder in this version:
students do not see their own results yet.

## 8. On a phone

Every page works on a phone. The worklist becomes a list of cards and the student page stacks in
one column.

<p>
  <img src="screenshots/07-worklist-phone.png" alt="Worklist on a phone" width="260">
  <img src="screenshots/08-student-phone.png" alt="Student page on a phone" width="260">
</p>

## 9. If something goes wrong

| What you see                                        | What to do                                                                                                |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| "The page is out of date. Reload it and try again." | You opened the link over plain `http`. Use the `https` link, or see the Setup requirements in the README. |
| "Too many failed attempts. Wait a minute"           | Wait a minute and sign in again.                                                                          |
| "The file has problems. Nothing was saved."         | Fix the lines in the table and upload the file again.                                                     |
| Signed out suddenly                                 | You were idle for 30 minutes. Sign in again.                                                              |

# AralAlert demo script

The presentation is 10 to 15 minutes. This script runs about 12 minutes and leaves 3 for
questions. Two students present, so each part has a speaker: **S1** and **S2**. Swap them if you
like, but both of you must speak and both must be able to answer every question.

## Before you walk in

Do this 30 minutes earlier, not in the room.

1. Clean the demo data in the Neon SQL editor, so the live import starts from nothing:
   `DELETE FROM students WHERE student_no LIKE '2024-9%';`
   `DELETE FROM sections WHERE code IN ('BSIT-3C', 'BSIT-3D');`
2. Start the server in production mode (`NODE_ENV=production` in `.env`):
   `node --env-file=.env src/server.js`
3. Start the tunnel in a second terminal: `cloudflared tunnel --url http://localhost:3000`.
   Copy the new `https://….trycloudflare.com` link into the README and the user guide, then
   commit it if the instructor needs it there.
4. Open the link on the laptop **and** on a phone using mobile data. Sign in on both once.
5. Have these ready: the three files in `demo/` on the desktop, the Model report tab, the
   screenshots in `docs/screenshots/`, and the app running on `http://localhost:3100` in
   development mode as a backup.
6. If you rehearsed the admin step (step 11 below), you linked a student number to an account.
   Deactivating an account keeps that link, so use a different number in the room: any other number
   from the worklist that nobody linked. Only `2024-0001` has an account after a fresh seed.
7. Sign out so the first thing the room sees is the sign-in page.

## Timeline

| Time        | Speaker | Part                               |
| ----------- | ------- | ---------------------------------- |
| 0:00–1:30   | S1      | Concept and motivation             |
| 1:30–3:30   | S2      | Architecture and stack             |
| 3:30–5:30   | S1      | AI integration                     |
| 5:30–10:00  | S2 + S1 | Live demo (S2 drives, S1 explains) |
| 10:00–12:00 | S1 + S2 | Challenges and how we solved them  |
| 12:00–15:00 | Both    | Questions                          |

## 1. Concept and motivation (S1)

- Advisers see grades late. By the time a student fails the midterm, there is little time to help.
- AralAlert takes class records an adviser already has and says, every week, **which students are
  at risk and what sets them apart**, so the adviser can talk to them early.
- It is not a chatbot and it does not call any outside AI. The AI is a model we trained and it
  runs inside our own server.
- It helps the adviser decide. It does not give grades and it does not replace judgement.

## 2. Architecture and stack (S2)

Draw or show this:

```
Browser (HTML, CSS, JS)  ──https──►  Express server (Node.js)  ──►  PostgreSQL (Neon)
  worklist, student page,              routes + validation               users, sections, students,
  import, model report                 CSV import  ──►  Random Forest    records, predictions,
                                       (src/ml, models/model-v2.json)    follow-ups, audit log
```

- **Front end:** plain HTML, CSS and JavaScript. No framework, so each page is small and fast on a
  phone.
- **Back end:** Node.js and Express. Every request body is checked with zod, passwords are hashed
  with bcrypt, forms carry a CSRF token, failed sign-ins are rate limited, and so are the admin's
  student-number lookups.
- **Database:** PostgreSQL on Neon. We write the SQL ourselves and change tables only through
  numbered migration files.
- **Roles:** admin, adviser, student. An adviser only sees their own sections. A second adviser
  gets "not found" for the first adviser's students.
- **Hosting:** Render is configured (`render.yaml`). For the demo the server runs on a laptop behind
  a Cloudflare tunnel so the instructor can open it from anywhere.
- **Quality:** more than 500 automated tests, lint and formatting checks, and GitHub Actions runs them on
  every push.

## 3. AI integration (S1)

- **Task:** classify a student into Excellent, Good, Average or At-Risk from eight values:
  attendance, weekly study hours, early-term grade, midterm grade (may be blank), quiz average,
  activity average, previous semester GWA and participation.
- **Model:** a Random Forest that we wrote ourselves in `src/ml/`. No AI library.
- **Training:** `npm run train`. The pipeline removes duplicates, fills missing values, caps
  outliers, tries 12 forest settings with 5-fold cross-validation, then scores the chosen forest on
  a test set it never saw (400 of 2,000 records).
- **Where it runs:** the trained forest is one file, `models/model-v2.json`. When an adviser
  imports a CSV, the server loads that file and scores every student. Nothing leaves our server.
- **Reasons:** for each student we compare each input with a typical Good student, measure the gap
  in standard deviations, and weigh it by how much the model relies on that input. The top three
  gaps are shown as "What sets this student apart". They are differences, not causes.
- **Suggested actions:** fixed rules we wrote, matched to the risk level and the reasons.
- **Why Random Forest:** mixed numeric inputs, no scaling needed, one tree overfits but many trees
  vote steadily, and it gives probabilities and input importance. We compared it with a Logistic
  Regression written by us on the same test set (macro F1 0.798 against 0.786), and published
  studies on student performance report Random Forest among the best methods (see the README).
- **Honest results:** the model report shows test macro F1 0.798 and At-Risk recall 0.838. Our
  targets were 0.80 and 0.85, so both are slightly **not met**, and the page says so. The training
  records are computer-generated, so these scores do not show how it does on real CTU students.
  That is why the page is labelled "Prototype".

## 4. Live demo (S2 drives, S1 explains)

Use the tunnel link. About 4½ minutes.

1. **Sign in** as `adviser@aralalert.test`. The worklist already shows made-up students from the
   seed. Say what the colours mean. (20 s)
2. **Import with a mistake.** Import, section `BSIT-3D`, program `BSIT`, 3rd year, file
   `BSIT-3C-week1-one-wrong-row.csv`. The page says nothing was saved and lists **line 7,
   attendance_rate, must be from 0 to 100**. Say: one bad row never half-saves a class. (40 s)
3. **Import the clean file.** Same section, file `BSIT-3C-week1.csv`. The page shows 30 students
   scored: 8 At-Risk, 7 Average, 10 Good, 5 Excellent, and that 2 have no midterm yet so their
   results are less certain. (40 s)
4. **Open the worklist.** Choose section BSIT-3D. At-Risk students are first, highest risk on top.
   (30 s)
5. **Open a student**, for example the first At-Risk one. Show the risk bars, the three reasons,
   the suggested actions and this term's records. Say again: comparisons, not causes. (60 s)
6. **Write a follow-up note** ("Met after class, agreed on a weekly check-in"), set a date and save.
   Reload to show it stays. (30 s)
7. **Next week.** Import `BSIT-3C-week2.csv` into BSIT-3D. The page says 0 added, 30 updated. Go back
   to the worklist: some students moved levels (three At-Risk students improved, several slipped).
   Open a student and show **Earlier weeks**. (50 s)
8. **Model report.** Show the Prototype banner, the baseline comparison, the confusion matrix and
   the most important inputs (early-term and midterm grades). (40 s)
9. **Phone.** Hold up the phone that is already signed in and show the worklist as cards. (20 s)

If there is time, about 60 seconds more, show the admin side:

10. **Admin dashboard.** Sign in as `admin@aralalert.test`. The Dashboard shows totals only. Point
    at "Students on class lists": the At-Risk number is the one advisers see on their worklists,
    and no student is named. The "Prototype" label is the same one as on the model report. If
    "Needs attention" is showing, read one line from it. (20 s)
11. **A student account from a student number.** Users, New user, role Student. Type `2024-0002`.
    After a short pause the name and section appear under the box, and the full name fills in by
    itself. Type an email and create the account. Say: an admin cannot browse student names, only
    check one exact number. (30 s)
12. **One student, one account.** Open New user again and type `2024-0001` (Juan, who already has an
    account). The box says he already has an account and to use Reset password. Say: the database
    already stops duplicates, and this is the plain-language version of that. (10 s)

**If something fails:** do not debug in front of the room. Say "that is the live link, let me show
you the same step locally", switch to the localhost tab, or show the matching screenshot in
`docs/screenshots/`.

## 5. Challenges and how we solved them (S1 and S2)

| Challenge                                     | What we did                                                                                                                             |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| No real student data                          | Generated 2,000 records with a fixed seed, cross-checked on the public UCI Student Performance data, and labelled the model a prototype |
| Not overselling the AI                        | Reported the baseline next to the forest and said where we missed our targets                                                           |
| Students without a midterm grade              | The midterm is optional: we still score them and show "results are less certain"                                                        |
| Messy CSV files from advisers                 | All-or-nothing import that lists every problem by line and column                                                                       |
| Explaining a prediction                       | Top three differences from a typical Good student, worded as comparisons                                                                |
| Sign-in on a hosted site                      | Secure cookies need https, so the laptop demo goes through the tunnel, and the server now prints which mode it is in                    |
| A free database that sleeps                   | Sessions live in PostgreSQL, and expired ones are cleaned at sign-in, not by a timer                                                    |
| Secrets committed by mistake                  | Rotated them at once, kept `.env` out of Git, and keep placeholders in `.env.example`                                                   |
| A page that scrolled sideways on small phones | Fixed the grid, and checked every page at 360 px wide                                                                                   |

## 6. Questions you should expect

**Why Random Forest and not something else?**
It handles mixed numeric inputs without scaling, a forest is steadier than a single tree, and it
gives probabilities and input importance for the explanations. We tested it against Logistic
Regression on the same test set and it was slightly better. Published studies on student performance
report Random Forest among the best methods too, though the gap to simpler methods is often small.

**How accurate is it?**
On our computer-generated test set, macro F1 is 0.798 and it catches 83.8% of At-Risk students.
That does not prove accuracy on real students. We did not tune on the test set to improve the
number.

**Why is the data computer-generated?**
Real grades need written permission from an adviser and the school. We built and tested the whole
system on made-up data. If an adviser agrees in writing, anonymized records stay in the ignored
`private-data/` folder, never in GitHub.

**Is it a chatbot or does it call an AI API?**
No to both. The model is our own code and runs inside the server.

**Where does the data go?**
Browser, our server, our PostgreSQL database. The AI step happens inside the server, so student
records are not sent to any AI company.

**How would you retrain it?**
Put new labelled records in a CSV, run `npm run train`, review the report, and save a new model
file. The app loads the model file at startup.

**How do the reasons work?**
For each input we measure how far the student is from the average Good student, in standard
deviations, weigh it by how much the model uses that input, and show the biggest three.

**Can an admin browse student names?**
No. The dashboard has totals only, and a test checks that no name or student number appears in it.
To make a student account the admin types one exact student number and sees that one student's name
and section. There is no search or list, and each admin is limited to 20 lookups a minute so nobody
can step through the numbers.

**Can two advisers see each other's students?**
No. Every adviser query is limited to that adviser's sections, and the tests check it.

**What is deployed where?**
Code on GitHub, database on Neon, server on a laptop behind a Cloudflare tunnel for the demo, and
Render configured through `render.yaml` as the permanent host.

**What would you do next?**
Validate with real, permitted records, give students their own status page, let admins manage
sections, and add model versions with comparison.

**Did you use AI tools to build it?**
Yes. We used an AI coding assistant to help write and review code and documentation, as the README
says. We ran and tested everything ourselves, and the model itself is our own code.

## Checklist for the last 5 minutes

- [ ] Laptop charged, charger in the bag, phone charged with mobile data on
- [ ] Server and tunnel running, link opens on the phone
- [ ] Demo data cleaned (step 1 above), signed out
- [ ] Both of you can open the model report and say the two numbers (0.798 and 83.8%)
- [ ] After the presentation: deactivate the demo accounts under Admin > Users

# Index planner

Plans clash-free NTU timetables. It is a student project, is not run by NTU, and does not connect to STARS.

## Run it on your computer

1. Install Node.js 22.13 or newer from nodejs.org.
2. Open a terminal in this folder and run `npm start`.
3. Open http://localhost:3000 and create a profile.

In test mode no email is sent. The 6-digit code appears in the terminal.

## Test it

Run `npm test` after changing the code.

## Files

- `server.js`: profiles, sign-in and saved plans
- `public/rules.js`: allowed email domain and password rules
- `public/logic.js`: reads class schedules and finds timetables
- `public/app.js`, `public/index.html`: the page
- `test/planner.test.js`: automatic checks
- `HOW_IT_WORKS.md`: a guide to the code
- `planner.db`: created on first run. It holds everyone's data, so never share or commit it.

## Before other students use it

- Host it on a service with HTTPS and a disk that keeps `planner.db`.
- Set these environment variables:
  - `NODE_ENV=production`
  - `RESEND_API_KEY` and `MAIL_FROM`: from a Resend account with a sending domain you own
  - `DB_FILE`: a path on the lasting disk
  - `TRUST_PROXY=1`: only if the host puts exactly one proxy in front of the app
- Back up the database, and publish a short privacy notice. You will hold names and emails, so read up on Singapore's PDPA.

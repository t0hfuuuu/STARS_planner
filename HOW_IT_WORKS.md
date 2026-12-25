# How it works

Read the files in this order: `public/rules.js`, `public/logic.js`, `server.js`, then `public/app.js`.

## Finding timetables (`public/logic.js`)

1. **Read.** `parseMods` turns pasted text into mods. Each mod has indexes, and each index has classes.
2. **Narrow down.** `options` drops indexes that are full or break a "Must" preference. If several have the same times, it keeps one.
3. **Search.** `search` picks one index per mod, starting with the mod that has the fewest choices. When two clash, it backs up and tries the next one.
4. **Rank.** `score` adds penalty points for early starts, gaps and so on. The lowest score comes first.
5. **Explain.** If nothing fits, `solve` looks for the cause, such as two mods that always clash.

The search stops after 150,000 steps so the page stays quick. The page then says the search was partial.

## Profiles (`server.js`)

1. Sign-up checks the email and password against `public/rules.js`, on the page and again on the server.
2. The server sends a 6-digit code. The profile is created only when the right code comes back.
3. Passwords are hashed with scrypt, so the database never holds the real ones.
4. Signing in gives the browser a random cookie. The database stores only a hash of it.
5. Plans save about half a second after each change.

## Easy first changes

- Longer passwords: `MIN_PASSWORD` in `public/rules.js`
- What counts as a good timetable: the numbers in `score` in `public/logic.js`
- The sample mods: `SAMPLE` in `public/logic.js`
- Colours: the `:root` line in `public/index.html`, and `HUE` in `public/app.js` for mods

Run `npm test` after each change.

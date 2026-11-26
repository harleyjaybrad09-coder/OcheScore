# OcheScore

React + Vite tournament manager using Supabase Auth and a Supabase Postgres database.

## Run locally

```bash
npm install
npm run dev
```

Open the local URL printed by Vite. The supplied `.env` contains the project URL and browser-safe publishable key supplied for this project. Never put a Supabase service-role or secret key in the frontend.

## Supabase setup

1. In Supabase SQL Editor, run `supabase/schema.sql` if the original database schema has not already been created.
2. Then run `supabase/upgrade_tournament_features.sql`. This adds bracket progression and secure, token-validated tablet scoring RPCs.
3. Run `supabase/add_group_size.sql` if using configurable group sizes.
4. Run `supabase/upgrade_scorer_and_bull_start.sql` to add scorer assignment and bull-up leg starts.
5. In Authentication → Providers, enable Email sign-in.
6. Confirm that the signed-in organiser owns the tournament they are managing.
7. In `.env`, set `VITE_USE_SUPABASE=true` after the SQL scripts have completed successfully.
8. Restart Vite after changing `.env` (`Ctrl+C`, then `npm run dev`).

## Implemented features

- Organiser email/password sign-in and registration.
- Create and switch between tournaments.
- Add, search and remove tournament entrants.
- Generate a single-elimination knockout bracket, including first-round byes.
- Assign fixtures to boards and record a winner from the organiser draw screen.
- Advance a recorded winner into the correct next-round slot.
- Create boards, assign a named scorer to each board, and display a unique QR pairing code for each board.
- On each new match, the scoring tablet asks which player won the bull to decide who starts leg one.
- The starting player alternates automatically at the start of every subsequent leg, regardless of who won the previous leg.
- Open `/kiosk/:pairingToken` on a tablet and submit visit scores.
- Persist scores and legs in Supabase; validate busts and checkout confirmation server-side; advance match winners automatically.
- Realtime match refresh in the organiser app when `VITE_USE_SUPABASE=true`.

## Notes and limitations

- The knockout generator is for single-elimination events. The other tournament format labels are saved as event metadata; group, round-robin and league scheduling are not implemented yet.
- A kiosk visit records the total score for a three-dart visit. For Double Out and Master Out, the scorer confirms whether the finishing dart was valid. Dart-by-dart checkout verification is not recorded.
- Kiosk writes go through database functions that validate the board pairing token. Do not expose a service-role key in browser code.
- Run the SQL upgrade before generating draws or opening board kiosks. The original schema alone does not contain the new bracket columns or kiosk functions.


## Recent additions

- The scoring kiosk includes a large touch keypad (0–9), clear/backspace controls, quick-score shortcuts and visit submission.
- Tournaments created with the **Round robin** or **League** format generate a round-robin schedule: each player faces every other player once.
- The Draw & results page displays a live league table for round-robin/league events. Standings award 2 points per completed win and use leg difference, legs won and player name as tie-breakers.
- These additions use the existing `matches` table and board-scoring RPCs; no additional Supabase SQL migration is required beyond the existing `upgrade_tournament_features.sql`.

## Group and round-robin formats

- **Round robin / League:** creates a full single round-robin schedule so every player meets every other player once, with a live table awarding 2 points for a win.
- **Groups + knockout:** automatically splits entries into balanced groups of up to four players, schedules a round robin within each group, and displays a separate table for each group. Once all group matches are complete, use **Create knockout stage** to qualify the top two from each group into a knockout bracket. Any required byes advance automatically.
- **Kiosk checkout confirmation:** when a visit takes the active player exactly to zero in Double out or Master out, the kiosk asks whether the finishing dart was valid. If not, it records the visit as a bust.


## Configurable group sizes

For the Groups + knockout format, choose 3 to 8 players per group when creating the tournament. The draw balances group sizes as evenly as possible and never puts more players in a group than the selected size. The top two from each group qualify for the knockout stage.

Before using this feature, run `supabase/add_group_size.sql` in the Supabase SQL Editor (or run the updated `supabase/upgrade_tournament_features.sql`). Existing tournaments default to 4 players per group.


## Board scorers and bull-up

Run `supabase/upgrade_scorer_and_bull_start.sql` once in Supabase SQL Editor after the existing schema and tournament-feature upgrade scripts. In Board control, enter a scorer name on each board and press **Save scorer**. The name appears on that board’s kiosk. When a match is assigned, the kiosk asks which player won the bull; tap that player’s name. The first leg starts with that player, and the starting player switches automatically for each new leg.

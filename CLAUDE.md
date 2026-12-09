# sprig (web)

A calm to-do list: draggable sections, a Today view, priorities, reminders, daily push notifications, auto-clear of done items after 12 hours, and a brain-dump notebook. This folder is the web app; the native Mac app and desktop widget live in `~/GlassTodo` and share the same Supabase data.

Live: https://hellosprig.vercel.app (Vercel project `sprig-list`; the old https://sprig-list.vercel.app still serves the same app, keep it: the database cron jobs, phone home-screen apps and their notifications use it).

## Stack
Vite + React + TypeScript, Supabase (auth + Postgres with row level security), `web-push` for notifications via the serverless function in `api/push.ts`, service worker in `public/sw.js`. Vitest for tests.

## Commands
```bash
npm run dev
npm test         # vitest
npm run build    # tsc -b, then vite build
```

## Where things live
- `src/App.tsx` - main UI; `src/useTodos.ts` and `src/useBrainDumps.ts` - data hooks; `src/supabase.ts` - client
- `src/bullets.ts` - bullet/list parsing (has tests in `bullets.test.ts`)
- `src/push.ts` + `api/push.ts` + `public/sw.js` - notifications
- `supabase/*.sql` - schema and feature migrations (`schema.sql`, `reminders.sql`, `daily-today.sql`, `auto-clear-done.sql`, `brain-dumps.sql`, `today-dates.sql` for overdue and tomorrow, `daily-skip-tomorrow.sql`, `today-order.sql` for the today drag order and the 12 hour clear-out). Run new ones in the Supabase SQL editor.
- `supabase/email-templates/` - styled auth emails (`SUBJECTS.md` lists subjects)

Secrets live in `.env` (see `.env.example`). Never commit it.

## Keep in sync with the Mac app
Table and column names are read by the Swift app (`~/GlassTodo/Shared/SprigAPI.swift`). If you rename or add a column, update the Swift models too.

## Look and feel
White with a soft pastel "aura" (lavender, peach, sky, pink, mint radial gradients) behind everything; glassy rounded cards; Apple-like grouped lists; one icon color.
- Font: General Sans (loaded from Fontshare in `index.html`), bold weights one step lighter than usual
- The aura colors shift a little with the season (`data-season` on `html`, set in `src/App.tsx`)
- Colors (in `src/styles.css`): ink `#3d5248`, muted `#5f6f67`, accent green `#4a7d62`, icon gray `#8a8f99`, sheet `#f6f9f7`
- Logo: a two-leaf green sprout `#6a9a80` (`public/logo.svg`). The app icons are round: the sprout on a circle of the aura (`public/favicon.svg`; the PNG icons are drawn from it, the home-screen one on white)

## Working here
- Deploy: `cd ~/jackies-to-dos && vercel deploy --prod`. Always run it from this folder, never from `~`.
- Git: public repo https://github.com/jackaysdev/sprig (`main`). Commit or push only when asked, and check what goes public first. Never commit `supabase/import-mac-list.sql` (her personal to dos, gitignored) or any signed Mac build (its certificate carries her Apple ID email).
- The Supabase CLI is logged in to a work account. Leave it alone and use the dashboard for this personal project.
- The "grown by jackays.dev" credit uses `PORTFOLIO_URL` in `src/App.tsx`, and the Supabase email templates link the same way. When the jackays.dev domain goes live, point them there and redeploy.
- Copy rules: no em dashes, no emojis, no eyebrow labels above titles. Use commas or periods, and icons instead of emoji. The pastel aura is the existing look; don't add new gradients elsewhere.

## Updates and to-dos (Notion)
Ideas, bugs and changes for sprig (web and Mac) are tracked in Jackie's "app updates" Notion database:
https://app.notion.com/p/d25a73a0c1bb47f28b57919e217c066a (data source `collection://a240fba4-441f-4f7e-9ec7-86e38c22651d`).
Each row links to its app through the `project` relation. This app's project page is https://app.notion.com/p/f698abcb67d74d39b72c9140533b29f8.
Fields: `name`, `type` (idea, bug, update, polish), `status` (inbox, next, in progress, done), `priority` (high, medium, low), `notes`, `done on`.

- Before starting work, check this app's open items (status inbox, next or in progress) and mention any that relate to the task.
- When Jackie asks what's next, answer from this list: `next` first, then by priority.
- When you start an item, set its status to `in progress`. When it ships, set status `done`, set `done on` to today, and add a one-line note of what changed.
- If you notice a bug or idea outside the current task, add it as a new row (status `inbox`, the right `type`, linked to this project) instead of fixing it unasked.
- If the Notion tools aren't available, list the changes at the end of your reply so Jackie can update the database.

## Keep Notion in sync
This file is mirrored in the "claude context" toggle at the bottom of the sprig page in Jackie's Notion projects database:
https://app.notion.com/p/f698abcb67d74d39b72c9140533b29f8

Whenever you change this file, or change anything it describes (stack, commands, folder layout, rules, colors, fonts, logo), also:
1. Update this file so it stays accurate.
2. Update the "claude context" toggle on the Notion page to match. Use the Notion tools if they're connected; edit only that toggle and leave the rest of the page (description, to-do lists, cover, icon) alone. That toggle covers both the web app and the Mac app (`~/GlassTodo`), so only edit the web-app part plus anything shared.
3. If the project's status, live URL, tech stack or one-line notes changed, update those properties on the same Notion page too.

If the Notion tools aren't available, say so at the end of your reply and list what needs updating, so Jackie can do it.

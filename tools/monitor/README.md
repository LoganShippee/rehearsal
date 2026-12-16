# Rehearsal Monitor

A local dashboard showing whether the homework server is healthy and how it is being used, for the live site and an optional staging copy.

To open it as a Mac app (no Terminal window, stops automatically when you quit):
- Build and install once: `tools/monitor/build-app.sh --install`
- Open **Rehearsal Monitor** from `/Applications` (or Spotlight).
- If Cloudflare asks you to sign in again, click **Sign in to Cloudflare** in the top banner (or **Account → Sign in to Cloudflare…**) and finish in your browser.

Or run it in the terminal with `tools/monitor/run.sh` (first time only: `chmod +x tools/monitor/run.sh`). It starts on http://127.0.0.1:8790 and opens in your browser. Press Ctrl+C in the terminal to stop it.

It is read-only. It checks the health and version pages, asks the database for counts with SELECT queries, and reads GitHub download counts and Cloudflare request numbers. It never writes to any database or server.

Everything stays on this computer. The server only listens on 127.0.0.1, and it refuses requests with any other host name.

What it shows about people:
- **Teachers:** a "Teacher accounts" table with each teacher's email, name, last active date, plan, beta code label, device type, and counts of their classes, students, homework and work turned in. A "Beta codes by code" table lists which teachers used each code. This is for running the service (support, beta follow-up), so don't screenshot or share it.
- **Students:** counts only, never names, emails or codes.
- **Beta codes:** label plus the last 4 characters, never the full code.

Usage cards (live only, all counts, queries in `analytics.py`):
- **Last 30 days:** bar charts per day (by this Mac's clock) of students who practiced, work turned in, and teacher sign-ups. Test students are left out. Hover a bar for its number.
- **Teacher sign-up funnel:** of all teachers who signed up, how many made a class, added students, assigned something, got work turned in, and were active in the last 30 days.
- **Website visits:** visits per day (UTC days), where they came from (promo links like YouTube or Instagram), and the top pages. "/other" is older rows from before unknown addresses got a 404, mostly scanner bots.
- **Student tool use:** for each student tool over 30 days: students, classes, opens, minutes (capped at 60 per student per day) and guest sessions.

Device type comes from the browser's user agent. The Mac app reports itself as Safari and the Windows app as Edge, so it shows Mac or Windows, not app vs browser. iPads usually show as Mac too, because iPad Safari sends a Mac user agent.

Teacher and student sessions are deleted about 5 weeks after the last visit, so "Last active: Over 5 weeks ago" and "Students not signed in for 5+ weeks (or never)" can't be more exact than that.

Optional: copy `config.json` next to `server.py` with `stagingApi` and `stagingSite` set to your staging addresses (both start with https://). Without it, the staging sections say they are not set up.

Optional Cloudflare numbers: set `CLOUDFLARE_API_TOKEN` (with Analytics: Read permission) and `CLOUDFLARE_ACCOUNT_ID` in your terminal before running `run.sh`.

Download counts need the GitHub CLI (`gh`) to be signed in. Database counts need `npx wrangler` to be logged in.

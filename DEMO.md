# The public demo

A separate copy of the system to send to salon owners. It shows an invented salon, "Kanga Lane Studio", and lets
visitors use everything: the booking website, the shop, and the staff side as Owner, Reception or Stylist.

- Sample data is refilled every night at 03:00 (Nairobi). If the server was asleep, it happens when it next wakes up.
- M-Pesa is simulated and approves itself after a few seconds.
- No SMS, email or photo upload ever leaves the demo, even if real keys are set.
- Visitors share the same data until the next reset.
- Changing passwords and adding or editing branches are switched off.

## Putting it online (Render + Neon)

1. Push the latest code of **both** projects (client and server) to GitHub.
2. In Neon, create a **new project** for the demo and copy its connection string.
3. In Render, choose New > Blueprint, pick the server repository, and set the blueprint file to `render.demo.yaml`.
4. Paste the new connection string when asked for `DATABASE_URL`.
5. If Render gives the service another address, put it in `PUBLIC_BOOKING_BASE_URL`.

The first start creates the tables and the sample data by itself.

Client changes do not trigger a new demo build, because Render only watches the server repository. After changing the
client, open the demo service in Render and choose Manual Deploy.

**Do not put the demo on Vercel.** The client's `vercel.json` sends every request to the real salon's server. The build
stops with an error if you try.

## Safety

With `DEMO_MODE=true` the server only runs on a database it has marked as its own, and it only marks a database that is
empty. If `DATABASE_URL` points at real salon data, it refuses to start and changes nothing.

## On your own computer

Build the client in demo mode, then start the server with an empty database (PowerShell, from `server/`):

    cd ../client; $env:VITE_DEMO = "true"; npm run build; Remove-Item Env:VITE_DEMO; cd ../server
    $env:DEMO_MODE = "true"; $env:SERVE_CLIENT = "true"; $env:DATABASE_URL = "postgresql://...your empty demo database..."
    npm run dev

Then open http://localhost:8000. Use a separate terminal, because these settings stay until you close it.
Building this way puts the demo version in `client/dist`; run a normal `npm run build` there afterwards if you use that folder.

`npm run demo:reset` refills the sample data straight away (with the same settings).
Raise `DATA_VERSION` in `src/demo/demo-reset.ts` after editing the sample data, so the live demo picks it up.

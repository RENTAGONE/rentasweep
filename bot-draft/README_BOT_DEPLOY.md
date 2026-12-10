# Rentagone — Bot Deployment

This is the Discord bot half of Rentagone, packaged separately from the
website since they deploy to different hosts.

## What's in here
- `bot/` — the Discord bot (Node.js, discord.js v14)
- `database/` — Mongoose schemas, SHARED with the website via the same
  MongoDB connection (MONGO_URI). Both this bot and the website deploy
  their own copy of this folder, but they must point at the SAME MongoDB
  database for updates to sync between them.
- `package.json`
- `.env.example` — every variable this bot needs is marked "required —
  bot only" or "required — both" in the comments. Skip anything marked
  "website only."

## Run
```
npm install
npm run bot
```

## Keep in sync with the website
`bot/config.js` here and `config.ts` in the website deployment mirror the
same permission/role config. If you ever edit one, edit the other
identically — there's a diff-check pattern described in the original
project prompt for verifying this programmatically.

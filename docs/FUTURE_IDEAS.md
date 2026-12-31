# Future ideas

Items noted for after launch. Nothing here is built yet.

## Email support bot with AI replies

Goal: a support bot watches the verified support inbox (rentasweep.app@gmail.com), reads each message, finds the real issue, and sends one clear reply written for that exact issue.

Notes for later:
- Add an AI API key to the email integration when we build this.
- Verify the sender and the inbox first, then classify each message into issue types (login, pairing, payments, discovery, refunds, abuse, other).
- One reply per issue type, with the facts from the message filled in. Never send the same generic reply to every ticket.
- Keep a human review queue for account, payment and abuse cases.
- Log every sent reply so the owner can audit it in HQ.

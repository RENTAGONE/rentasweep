# RentaSweep Refund and Cancellation Policy

Review draft for legal counsel. NOT reviewed and NOT approved for publication.
Last updated: [OWNER TO SUPPLY: publication date].
Operator: [OWNER TO SUPPLY: full legal name].
Support: [OWNER TO SUPPLY: monitored support email].

## 1. Scope

This policy applies to paid RentaSweep plans. The live plans, prices, currency, billing interval, included usage and payment methods must be shown on the pricing page and at checkout or in the payment instructions. [OWNER TO SUPPLY: list live plans and prices, or confirm the config labels `PRICE_PRO` and `PRICE_AGENCY`.]

## 2. How paid plans are activated

Paid plans are activated after we confirm the payment. The current product supports manual payment rails configured by the owner (bKash, Nagad, USDT, Payoneer labels are available in runtime configuration) and an optional LemonSqueezy webhook. [OWNER TO CONFIRM: which rails are live, who is the merchant of record, how confirmation works and expected activation time.] We do not promise instant activation when a payment needs manual review.

The application database stores payment reference, amount, requested plan, status and reviewer note. It does not store full card numbers. Any hosted checkout provider handles card data on its own pages under its own terms.

## 3. Refund windows stated on the public summary

The current public refund summary states:
- First payment: ask within 14 days of your first payment.
- Renewal payment: ask within 7 days of a renewal payment.
- Approved refunds are sent within 10 business days to the original payment method.

[OWNER TO CONFIRM: that these windows and the 10 business day processing target match the live payment rails and are approved by counsel. If auto-renewal is enabled later, renewal notice, cancellation and refund wording must be reviewed again.]

## 4. How to request a refund or cancellation

Email [OWNER TO SUPPLY: monitored support email] from the address on your account. Include:
- Account email.
- Transaction ID or payment reference.
- Amount, currency and payment date.
- Plan name and a short reason for the request.

Never send full card numbers, passwords, one-time codes or API keys. We may ask for reasonable details needed to find and verify the payment.

Cancellation: [OWNER TO SUPPLY: the live cancellation route and whether access ends immediately or at the end of the paid period. The current product does not expose an automatic cancel button; confirm the support process and state it clearly.] Do not make cancellation harder than signup where applicable law prohibits that practice.

## 5. Processing approved refunds

Approved refunds are sent within 10 business days to the original payment method. Banks, mobile money providers and card issuers can take longer to show the credit; that timing is outside our control. Any payment provider fee treatment must be disclosed if it reduces the refund. [OWNER TO CONFIRM: who bears payment provider fees.]

## 6. When a refund may be refused

We may refuse a refund where:
- The account was suspended or terminated for a credible breach of the Terms or Acceptable Use policy.
- The request is fraudulent or relates to an unauthorised payment that the payment provider is already handling.
- Payment provider rules or law require refusal or a different process.
- [OWNER TO CONFIRM any further lawful grounds.]

We will give a reason if we refuse and tell you how to ask for a review, where required.

## 7. Chargebacks and payment disputes

Please contact us first so we can investigate. You can still use your card issuer or payment provider dispute process. We will provide transaction records to the payment provider as needed and will not retaliate against a lawful dispute.

## 8. Usage credits and unused time

[OWNER TO DECISION: state whether unused lead credits roll over, expire, or convert to a cash refund. The current build has no automatic credit rollover or cash conversion. Do not promise either until approved.]

## 9. Your legal rights

This policy does not limit mandatory consumer rights under the law that applies to you. If a mandatory right gives you a longer period or a broader remedy, that right applies.

## 10. Publication blockers

- Confirm live payment rails, merchant of record, taxes, currency and activation process.
- Confirm the cancellation route and effective date.
- Confirm the 14 day, 7 day and 10 business day wording against each rail.
- Obtain local counsel review, especially if selling to consumers or targeting UK/EU customers.
- Update the public `/refund` summary and checkout text to match this document.

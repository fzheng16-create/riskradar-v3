# RiskRadar

**Live app:** https://riskradar.amplify.app

A plain-language scam and risk checker for everyday people, freelancers and small sellers.
Paste a text, email, link or payment request and get:

- a **risk score** from 0 to 100
- a **level**: `safe` (under 30), `review` (30 to 59) or `block` (60 and up)
- the **top reasons**, each quoting the exact words that triggered it
- **what to do next**

Built for the AWS Builder Center "Amplify Your Ideas" challenge.

## Why

Risk teams at payment companies drown in false positives and slow manual review.
Ordinary people and small businesses get even less help: they see one odd text or one strange
order and have to guess. RiskRadar brings the same rules-first approach to them, explained in plain words.

## How it works

```
input  ->  rule engine  ->  score  ->  explanation  ->  advice
          (lib/rules.ts)  (lib/score.ts)  (lib/explain.ts)
```

1. **Rules first.** Each rule is a small, deterministic function that returns the evidence it found
   (a suspicious domain, "gift card", "within 24 hours", an amount 8x the usual one, and so on).
2. **Score.** Each rule has a weight between 0 and 1. Weights combine like independent probabilities,
   `score = 100 * (1 - (1 - w1)(1 - w2)...)`, so more signals raise the score but it never passes 100.
3. **Explain.** v1 uses templates, so every sentence comes from a rule and its evidence.
   An AI layer (planned, `lib/ai.ts`) may only rephrase those sentences; a guardrail rejects any rewrite
   that adds numbers that weren't in the original.
4. **Advise.** One overall step for the level, plus up to three specific steps for the strongest reasons.

### Rules in v1

| Rule | What it looks for |
| --- | --- |
| Suspicious link | raw IP, disguised characters, link shorteners, unusual domain endings, brand look-alikes, a brand name on someone else's domain |
| Pressure to act fast | "urgent", "within 24 hours", "account suspended" |
| Hard-to-reverse payment | gift cards, crypto, wire transfer |
| Credential request | passwords, one-time codes, SSN, card numbers |
| Impersonation | a well-known company or agency plus a request or link |
| Too-good offer | prizes, unexpected refunds, guaranteed returns |
| Secrecy | "keep this between us", "don't tell" |
| Fake charge notice | a renewal or charge notice that pushes you to call or click |
| Changed payment details | "send it to our new account" |
| Amount spike | amount 3x or more above the usual one |
| Unfamiliar payee | new payee, cross-border, new device or app |

## Check a CSV (v2)

The file is read and checked **in the browser**. It is never uploaded.
The page detects the file type from its columns, or you can pick it.

**Card or bank statement** (needs Date, Description, Amount; Currency and Country optional).
If the file has negative amounts, only negative rows count as charges and credits are skipped.

| Rule | Fires when |
| --- | --- |
| Possible double charge | same merchant, same amount, within 3 days |
| Tiny charge from a new merchant | under $2 from a merchant not seen earlier (card testing) |
| Much more than usual at this merchant | 3x or more the merchant's median |
| Much bigger than your usual purchases | 5x or more the file's median and at least $100 |
| Recurring charge went up | a steady recurring charge rises 20% or more |
| New subscription-like charge | first charge from a name like "membership", "premium", "trial" |
| Merchant not seen before | first appears after a month of other activity |
| International charge | non-USD currency, non-US country, or "intl"/"fx" in the name |

**Store orders** (needs Order ID or Customer Email, and Total; dates, countries, status and new-device columns optional).

| Rule | Fires when |
| --- | --- |
| Customer has a chargeback | any order from the customer has status chargeback or dispute |
| Frequent refunds | the customer has 2 or more refunded orders |
| Many orders in a short time | 3 or more orders from one customer within 24 hours |
| Billing and shipping countries differ | the two countries don't match |
| Ships abroad | shipping outside the US |
| Much larger than a typical order | 3x or more the median order |
| Large first order | first order from a customer at 2x or more the median |
| Throwaway email address | a temporary email domain |
| New device | the new-device column says yes |

Sample files (synthetic): `public/samples/card-transactions.csv`, `public/samples/store-orders.csv`.

## Pages

| Route | Status | Purpose |
| --- | --- | --- |
| `/` | v1 | Check a message or payment request |
| `/merchant` | v2, v3 | Check a CSV: a card statement or a store's order export. Flags risky rows, builds a review list, exports it as CSV or PDF |
| `/dashboard` | v3 | Risk distribution, top reasons for flagged rows, items waiting for review, recent message checks, PDF and CSV export |
| `POST /api/analyze` | v1 | JSON API behind the check page |

## Run it locally

Requires Node.js 22 or newer.

```bash
npm install
npm test          # rule and scoring tests
npm run dev       # then open http://localhost:3000
```

Try the API directly:

```bash
curl -X POST http://localhost:3000/api/analyze \
  -H "Content-Type: application/json" \
  -d '{"text":"USPS: Pay within 24 hours: http://usps-redelivery.top/pay"}'
```

## Data

All demo data in `data/samples.ts` is synthetic and written by hand.
No real company data, customer data, merchant lists or internal rules are used.
Messages sent to the API are analyzed in memory and not stored. The Dashboard reads results saved in your own browser (localStorage): the latest CSV review list, and for message checks only the score and top reason, never the message text. "Clear saved results" on the Dashboard removes them.

## Roadmap

- [x] v1: message check loop (input, score, reasons, advice)
- [x] v2: CSV check for card statements and store orders, review list, CSV export
- [x] v3: dashboard and PDF/CSV export
- [ ] AI rewrite of explanations (rephrase only, with guardrail)
- [x] Deploy on AWS Amplify: https://riskradar.amplify.app

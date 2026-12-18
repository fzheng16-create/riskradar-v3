# RiskRadar

**Live app:** https://riskradar.amplify.app

A plain-language scam and risk checker for everyday people, freelancers and small sellers.
Paste a text, email, link or payment request and get:

- a **plain verdict** first: "Stop. Don't pay, click or reply.", "Pause. Check before you act." or "No warning signs found."
- **Do this now**: 1 to 3 numbered steps you can follow right away
- the **reasons**, each quoting the exact words that triggered it
- a **risk score** from 0 to 100 as a reference: `safe` (under 30), `review` (30 to 59) or `block` (60 and up)

Built for the AWS Builder Center "Amplify Your Ideas" challenge.

## Why

Risk teams at payment companies drown in false positives and slow manual review.
Ordinary people and small businesses get even less help: they see one odd text or one strange
order and have to guess. RiskRadar brings the same rules-first approach to them, explained in plain words.

## How it works

```
input  ->  rule engine  ->  score  ->  explanation  ->  verdict and steps
          (lib/rules.ts)  (lib/score.ts)  (lib/explain.ts)  (lib/actions.ts)
```

1. **Rules first.** Each rule is a small, deterministic function that returns the evidence it found
   (a suspicious domain, "gift card", "within 24 hours", an amount 8x the usual one, and so on).
2. **Score.** Each rule has a weight between 0 and 1. Weights combine like independent probabilities,
   `score = 100 * (1 - (1 - w1)(1 - w2)...)`, so more signals raise the score but it never passes 100.
3. **Explain.** v1 uses templates, so every sentence comes from a rule and its evidence.
   An AI layer (planned, `lib/ai.ts`) may only rephrase those sentences; a guardrail rejects any rewrite
   that adds numbers that weren't in the original.
4. **Decide.** A verdict line for the level (stop, pause or okay), then up to three concrete steps for the strongest reasons.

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
Messages sent to the API are analyzed in memory and not stored. The Dashboard reads results saved in your own browser (localStorage): the latest CSV review list, and for message checks only the level, score, top reason and your follow-up answer, never the message text; and the keywords, merchants and customers you asked it to remember. "Clear saved results" on the Dashboard removes them.

## Security (v3.1)

- Security headers on every page: no embedding in other sites' frames, no MIME sniffing, a strict referrer policy and HTTPS only.
- The check API allows 30 requests a minute per caller (in memory per server instance; use a firewall rule such as AWS WAF for heavy traffic).
- Exported CSV files neutralize cells that a spreadsheet could run as a formula.
- `npm audit` reports 0 known vulnerabilities as of Dec 17, 2026.
- The Dashboard checks saved browser data before using it, so old or broken data is ignored instead of breaking the page.

## Rows that need a manual check (v3.2)

RiskRadar doesn't guess when a row is unclear. These rows get no score and go to a separate "Needs a manual check" list, which is also in the CSV and PDF exports:

- Amount or date missing or unreadable, an amount of 0, or no description.
- Plus/minus signs: in a file where charges are negative, a positive amount that doesn't read as a refund, deposit or payment; a refund with no charge from that merchant, or bigger than what was paid; a Type column (Sale, Return, CR, DR) that disagrees with the sign; both a debit and a credit on one row.
- A file with no minus signs where a row reads like a refund or deposit.
- Store orders with a negative, zero, missing or unreadable total.

Charges written as `-45`, `45.00-`, `(45.00)`, `45.00 DR`, or in a separate Debit column are all understood.

## Decisions, not just scores (v3.3)

A score alone doesn't tell you what to do, so every result now leads with an action. The actions are fixed text tied to each rule in `lib/actions.ts`; nothing is generated.

- **Message check:** a verdict line, then numbered steps, then the reasons. The score is a small line at the bottom.
- **CSV rows:** each flagged row has an action label. Store orders: `Don't ship yet` (block), `Contact customer first`, `Ship with signature`, `Hold and verify`, `Verify address`, `Verify customer`, or `Okay to ship`. Card statements: `Ask for a refund`, `Call your bank`, `Check your receipt`, `Confirm it was you`, `Check the price change`, `Cancel if unwanted`, or `No action`. Unclear rows say `Check by hand`.
- **To-do list:** the CSV page, Dashboard and PDF group the pending rows by action, most urgent first, for example "Don't ship yet: 4". A row leaves the list once you mark it "looks fine" or "confirmed fraud".
- The CSV export has an `action` column.

## Learning from your feedback (v3.4)

RiskRadar now asks whether it was right, and remembers what you tell it.

- **Was this right?** After a message check, answer It was a scam, It was fine or Not sure yet, now or later on the Dashboard.
- **Accuracy:** the Dashboard counts scams caught, false alarms and misses, and for the latest CSV file how many reviewed flags were real. A feedback log CSV can be downloaded.
- **Your keywords:** when a scam got through or was caught, you can add the words or links that gave it away. Later message checks flag them as "A phrase you flagged before". Terms with an @ or 6 or more digits are refused, so emails, phone and account numbers aren't saved.
- **Remembered merchants and customers:** after you mark a CSV row as confirmed fraud, you can remember that merchant or customer. Later files flag it ("Dispute this charge" or "Don't ship yet").
- What you teach RiskRadar only adds warnings, never removes them. It is saved only in your browser, and can be removed one by one or all at once on the Dashboard.

## Known limits

- The PDF report uses a built-in Latin font, so Chinese and other non-Latin text may not print correctly in it.
- Rules are simple keyword and pattern checks. They can miss new scam wording and can flag a harmless message.
- The rate limit is kept in server memory, so each server instance counts on its own.
- Feedback, keywords and remembered merchants live in one browser. They don't follow you to another device, and clearing browser data removes them.

## Testing

`npm test` runs 90 tests. `VALIDATION.md` lists the step-by-step checks to run before each deploy.

## Roadmap

- [x] v1: message check loop (input, score, reasons, advice)
- [x] v2: CSV check for card statements and store orders, review list, CSV export
- [x] v3: dashboard and PDF/CSV export
- [x] v3.1: security headers, API rate limit, safe CSV export, clearer disclaimer
- [x] v3.2: bug fixes (whole-word matching, look-alike link check, CSV amounts, dates and US locations, first-order logic, upload and error handling) and a manual-check list for unclear rows and plus/minus signs
- [x] v3.3: results lead with a verdict and concrete steps; CSV rows get action labels; a to-do list on the CSV page, Dashboard and PDF
- [x] v3.4: "Was this right?" follow-up, accuracy on the Dashboard, a feedback log, and keywords, merchants and customers you flagged are watched for in later checks
- [ ] AI rewrite of explanations (rephrase only, with guardrail)
- [x] Deploy on AWS Amplify: https://riskradar.amplify.app

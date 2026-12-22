# IMAGO CRM: sales intelligence

Audit, architecture, sequence and costs. December 22, 2026. It extends the roadmap in [CRM-AUDIT.md](CRM-AUDIT.md) and uses the same words: planned, implemented, tested, deployed.

**No sales intelligence feature is built or switched on.** Only the data links of section 5 exist. They are tested on the branch `feat/crm` and not deployed.

Mockups, in French and English, with fictitious data: [mockups/ai-sales-intelligence.html](mockups/ai-sales-intelligence.html).

## 1. Summary

- **Most of the value needs rules, not AI.** Late reorders, unanswered quotes, falling sales and passed closing dates are calculations. They can start first, and cost nothing per use.
- **AI is for words:** explaining, summarizing, preparing a meeting, drafting an e-mail, finding actions in a conversation. It never calculates an amount.
- **A person decides.** Every recommendation is accepted, postponed, dismissed with a reason, or turned into a task or an opportunity.
- **The main gap is history.** Business Central (BC) gives five years of invoices. IMAGO records no customer conversations yet, and its wins and losses are recent.
- **No machine learning yet.** Section 7 sets the amount of data and the test each model must pass first.
- **Estimated AI cost:** about US$50 to US$100 a month for eight salespeople, depending on the model (section 9).

## 2. Audit

### 2.1 AI already in IMAGO

| Part | What it does | Reuse |
|---|---|---|
| `server/assistant.ts` | Help chat with 7 read-only tools on requests, estimates, production files and accounting documents. Rights are checked again at each tool. Secrets and links are removed from what the model reads. Record contents are treated as data, never as instructions | **Base of the new system** |
| `server/salesAi.ts` | Reads a customer request (text, images, PDF) into specifications, with assumptions, questions and a confidence level; estimating chat | Pattern for extracting actions |
| `server/extract.ts` | Reads vendor invoices | Not needed |
| `server/openai.ts` | Structured answers, checked against a schema | Reuse |
| `server/aiUsage.ts` | Monthly calls and tokens; limits for the organization and each user | Extended (section 5) |
| Dictation | Voice to text, needs an OpenAI key | Reuse for call notes |

**Limits found**

| Limit | Consequence | Correction |
|---|---|---|
| One model for every use | Paying the same for a short label and a meeting summary | One model per use, in the settings (A2) |
| Cost and model were not recorded | No operating cost by feature | **Done**, section 5 |
| No tools for accounts, opportunities, BC orders, contacts or tasks | The assistant cannot prepare a meeting | New read-only tools (A2) |
| Each tool loads a whole collection | Slower as records grow | Read by account, through the indexes of Phase 1 |
| Conversations are not kept | Nothing to evaluate | Keep the opinion given on each text, not the conversation |
| Google models are supported for invoices, not for the chat | Different features by supplier | Choose Anthropic or OpenAI for sales |

### 2.2 Historical data

| Source | What it holds | Limits | Good for |
|---|---|---|---|
| BC invoices | Up to 5 years, by order: customer, date, amount, currency, salesperson | The lines (products) are not read in bulk today. Invoices without an order number are left out of the order history. At most 25,000 invoices per read | Rhythm, reorders, erosion, dormant customers |
| BC products | Items and categories | Product families must be checked | Cross-selling |
| Requests and estimates | Stage history with dates, specifications, reasons for loss | Real volume not measured | Scoring, win rate |
| Quotes | Sent, first opened, answer | Only the first opening is kept | Follow-ups |
| Costs of a quote | Copied when it is sent | Only since Phase 2 | Estimated margin |
| Actual costs | Not available: production files have no actual hours or material | Phase 8 | Nothing yet |
| HubSpot copy | 1,011 contacts, 641 contacted at least once | Only the current state, replaced at each import. No deals, e-mails or calls | Prospects, dormant contacts |
| E-mails, calls, meetings | Typed by hand since Phase 4; nothing read from Outlook | Phase 3 | Summaries, engagement |
| Past forecasts | None | Starts with the weekly copy, section 5 | Forecast accuracy |

**Production was not opened**, so real volumes are unknown. A script counts them. It reads only, and prints no name or amount. On the production server:

```
node --env-file=.env server/checks/historyAudit.ts --bc
```

It was run on the local database without the BC part, which cannot be tested here.

## 3. Gap analysis

"Data" says whether the data exists today. The letters are the steps of section 8.

| Need | Exists today | Missing | Data | Step |
|---|---|---|---|---|
| **1. IDENTIFY** | | | | |
| Ideal customer profile | Accounts, invoices | Industry on accounts; calculation of the common traits of the most profitable customers | Partial | A4 |
| Prospect discovery | HubSpot contacts, prospects | Comparison with the profile; web research approved by a person | Partial | A4 |
| Buying signals | Public form, first opening of a quote | Conversations; external signals | Weak | A4 |
| Dormant customers | BC invoices | Rule | **Yes** | A1 |
| **2. FOCUS** | | | | |
| Explainable score | Margin, stage probability, recurring revenue, dates | Weights, calculation, display | **Yes**, except engagement | A3 |
| Manufacturing compatibility | Specifications, estimates, production files | Definition of what Pubco makes best | Partial | A3 |
| **3. ENGAGE** | | | | |
| Meeting preparation | Assistant, records | Account tools, screen | Partial | A2 |
| E-mail drafts | Assistant | Draft screen, opening in Outlook | **Yes** | A2 |
| Summaries and suggested actions | Extraction pattern | Recorded conversations (Phase 3) | **No** | A3 |
| **4. MANAGE** | | | | |
| Unanswered quotes, passed dates, stalled sales | Quotes, stages, dates | Rules, alerts | **Yes** | A1 |
| Forecast accuracy | Weekly copy of the pipeline | Comparison report | From the first copies | A3 |
| Management alerts | Right to see all amounts | Summary page | **Yes** | A3 |
| **5. GROW** | | | | |
| Reorder prediction | BC invoices | Rule on usual intervals | **Yes** | A1 |
| Erosion | BC invoices | Rule on 12 months | **Yes** | A1 |
| Expansion and cross-selling | BC items | Invoice lines in bulk, checked product families | To verify | A4 |
| Profitability improvement | Quoted costs | Actual costs (Phase 8) | Partial | A5 |

## 4. Architecture

**Planned.** Of this section, only the recommendation record and the protections listed in section 5 exist.

```
 BC invoices      Requests, quotes,     Activities, tasks
 (read only)      amounts, costs        (Phases 3 and 4)
       \                 |                  /
        1. CALCULATIONS   server functions, tested, no AI
                         |
        2. RULES          thresholds and weights in crm.rules
                         |
        3. RECOMMENDATIONS   crm.recommendations, one per rule and subject
                         |
        4. WORDS (AI)     explanation, summary, draft: from the figures of step 1
                         |
        5. PERSON         accept, postpone, dismiss, convert
                         |
        6. RESULTS        won, lost, ordered: measured on the opportunity
```

If the AI is unavailable or its limit is reached, steps 1 to 3 continue and the recommendation shows its figures without a text.

### 4.1 Rule engine

It runs once a night and after events such as a quote answered. A rule has a name, a version, an on/off switch, thresholds, a priority, a validity period and a quiet period. They are changed on a **CRM › Règles** page with a new right, `crm.rules`. Each change gives a new version, so results can be compared.

Proposed starting values, to confirm with Sales:

| Rule | Condition | Valid | Quiet after closing |
|---|---|---|---|
| Quote unanswered | Sent 5 days ago, no answer | Until the quote expires | 10 days |
| Quote about to expire | 5 days before the end | 5 days | None |
| Closing date passed | Open sale, date in the past | 30 days | 14 days |
| Stalled sale | No movement: 14 days (10 in negotiation) | 30 days | 14 days |
| Reorder due | 4 orders or more, regular, usual interval passed | 45 days | 30 days |
| Falling sales | 12 months at least 20% below the 12 before | 60 days | 90 days |
| Dormant customer | Twice the usual interval, or 12 months | 90 days | 180 days |
| Low margin | Below the target set by management | Until sent | None |

**Who receives it:** the owner of the open request, then the account's representative, then the Sales manager. The second step needs the representative linked to an IMAGO user (`sales.reps.userId`, step A1).

**Overload:** at most five new recommendations a day per person, most urgent first. The rest wait.

### 4.2 Recommendation

| Asked for | Field |
|---|---|
| Ownership | `ownerId`, and the permanent `accountId` |
| Priority | `priority`, 1 to 3 |
| Supporting evidence | `evidence`: each figure with its source and the right needed to read it |
| Confidence | `confidence`: low, medium, high, given by the rule from the amount and regularity of the data |
| Suggested action | `action`: call, e-mail, task, opportunity, review |
| Status | `open`, `accepted`, `postponed`, `dismissed`, `converted`, `expired` |
| Expiration | `expiresAt` |
| Outcome | `outcome`, with `taskId` and `resultRequestId` |
| No duplicates | `key` = rule + subject. **The database refuses a second live one.** After closing, the quiet period applies |

Dismissing needs a reason. Postponing needs a date before the expiration. Converting needs the task or opportunity created. If two accounts are merged, their recommendations follow the account kept, and the next run closes the double.

### 4.3 Score

Five parts, 100 points, each shown with its reason. No hidden calculation.

| Part | Starting weight | Calculated from |
|---|---|---|
| Profitability | 25 | Estimated margin against the target |
| Manufacturing compatibility | 20 | Similar jobs done, usual formats and processes |
| Recurring revenue | 20 | Recurring amount × times per year |
| Win probability | 20 | Stage, or the probability typed with a reason |
| Engagement | 15 | Time since the last answer, quote opened |

Missing data is shown as missing, and the score is given on the points available. A person without the right to see costs sees the order of priority, not the profitability line.

### 4.4 Generative AI

| Use | Reads | Gives | When |
|---|---|---|---|
| Explanation of a recommendation | Its evidence | 2 sentences, FR and EN | At night, grouped |
| Meeting preparation | Account, sales, quotes, notes | One page with sources | On request |
| E-mail draft | Reason, quote, last exchanges | Text to edit | On request |
| Summary of an exchange | One saved e-mail or note | Summary and actions with the sentence they come from | When it is saved |
| Questions in the assistant | New read-only tools | Answer with links | On request |

**Checks on every text:** answers follow a fixed schema; any amount, percentage or date absent from the evidence rejects the text; sources are shown; the text says it was written by AI; the reader can mark it useful or not.

**Before a model is used or changed:** 40 real cases, half in each language, chosen and scored by Sales.

### 4.5 What the AI cannot do

These limits must be in the code, not only in the instructions given to the model. Each one will have its own test.

| Forbidden | How it is prevented |
|---|---|
| Send to a customer | The AI is given no sending tool. The draft opens in Outlook, where the person sends it |
| Change a price or a discount | The AI's tools only read. Drafts take prices only from an issued quote |
| Change BC or a financial record | BC is read only here. Amounts keep their own routes, used by people |
| Move a sale | Neither the engine nor the AI can call the stage routes |
| Follow an instruction hidden in a customer e-mail | Contents are treated as data, and no tool can act |

### 4.6 Rights and confidentiality

- `crm.recommendations`, `ai.calls` and `crm.snapshots` are not served by the general record address.
- These three collections are already protected this way. Each figure carries the right it needs. A salesperson without `sales.costs.view` does not receive the cost, and a flag says that something is hidden.
- The AI works with the rights of the person who asked. A text prepared at night uses only figures its owner may see.
- Sent to the supplier: only what the use needs. Never salaries, passwords, bank details or accounting documents.
- **Supplier:** the agreement on data retention and location must be reviewed for Law 25 before A2. Claude Opus 5.6 requires a 30-day retention by the supplier.
- `ai.calls` keeps who, when, the use, the model, tokens and cost. Never the question or the answer.
- Recommendations concern customers, not employees. Results by person are visible to that person and to holders of `sales.forecast.all`.

## 5. Data links added now

Added to Phase 2, tested, not deployed. They were chosen because they cannot be rebuilt later, or because they protect records from the first day.

| Added | Why now |
|---|---|
| `src/modules/sales/recommendations.ts`: the record, decisions, quiet period, what a reader may see | Tasks, requests and AI calls can already point to it |
| Unique index on live recommendations | No duplicates, even if two processes run together |
| `sales.requests`: `contactId`, `originRecommendationId` | Measure what recommendations bring. Written by the server only |
| `pm.tasks`: `accountId`, `requestId`, `recommendationId`, all optional | No second task manager. Existing tasks are unchanged |
| `ai.calls`: model, tokens, cached part, cost | Real cost by use. An unknown price is left empty, never zero |
| `crm.snapshots`: the open pipeline, once a week | **Forecast accuracy cannot be calculated afterwards without it** |

**What changes once deployed:** the server makes the weekly copy by itself, inside IMAGO's database, and records the cost of AI features already in use. Nothing new appears on screen.

Added in Phase 4: the rules (kept as `tasks.rules`), `crm.activities`, and tasks without a project. Still to add, without any rebuild: `sales.reps.userId`, owner and industry on accounts, choosing the contact on screen.

## 6. Management indicators

| Indicator | Calculation | Caution |
|---|---|---|
| Opportunities from recommendations | Requests with `originRecommendationId` | |
| Recovered dormant customers | Dormant at the time, then invoiced within 180 days | |
| **Related** gross profit | Profit of the won opportunities above | Not proof of cause |
| **Incremental** gross profit | Difference from a comparison group | See below |
| Acceptance rate | Accepted or converted ÷ decided | Reasons for dismissal beside it |
| Quote conversion | Accepted ÷ (accepted + declined + expired), by month sent | Revisions of a quote count once |
| Forecast accuracy | 100% less the average gap between the weekly copy and what was won | Needs 3 months |
| Administrative time saved | Texts used × minutes agreed with Sales, less correction time | An estimate, shown as such |
| AI cost | `ai.calls`, by use and by month | US dollars |

**Incremental profit** needs a comparison. For the reorder and dormant rules, a random 10 to 20% of cases would be recorded without being shown. This is a management decision (section 10): some opportunities would not be signalled during the test.

## 7. Machine learning: conditions

Rules come first and remain the reference. A model is tried only when the data is there, tested on a **later** period than the one it learned from, and used only if it beats the rule.

| Model | Minimum data | Must beat | Test |
|---|---|---|---|
| Reorder date | 100 customers with 13 orders each | Median interval | Average error in days at least 15% lower, on the last 12 months |
| Win probability | 200 won and 200 lost, with their stage dates | Probability by stage | Better Brier score, and predicted rates within 10 points of the real ones |
| Loss of a customer | 100 customers lost, 3 years | Rule of twice the interval | More losses found for the same number of alerts |

These minimums are starting points. A model that passes runs three months beside the rule, unseen, before replacing it. It is checked every quarter, and the rule returns if it does worse. At the current pace, the win probability will probably be the last one possible.

## 8. Development sequence

CRM work continues. Each step has an on/off switch and starts with a pilot group. **None is deployed without approval.**

| Step | Content | Needs | Size | Done when |
|---|---|---|---|---|
| **A0. Foundation** | Audit, data links, mockups | Phase 2 | S | **Tested**, not deployed |
| CRM 3 and 4 | Activities, Outlook button, tasks, My day | | L + M | See CRM-AUDIT.md |
| **A1. Rules without AI** (engine, 6 rules, My day and conversion to task **tested**; the rest planned) | Engine, `crm.rules`, 7 rules (all except low margin), My day, conversion to task or opportunity | Phases 1 and 2 deployed, Phase 4 | L | The pilot decides on 70% of what it receives |
| **A2. Words** | Explanations, meeting preparation, e-mail drafts, assistant tools, cost by use | A1, supplier agreement | M | 80% of texts judged usable without important correction |
| **A3. Focus and management** | Score, low margin rule, summaries and actions, forecast accuracy, alerts | A2, Phase 3, 3 months of copies | L | The monthly forecast review is done in IMAGO |
| **A4. Identify and expand** | Customer profile, prospects, cross-selling | Product families checked | L | Prospects retained by Sales are followed in the pipeline |
| **A5. Prediction** | Models of section 7, profitability with actual costs | Data thresholds, Phase 8 | L | A model beats its rule |

Phase 4 (tasks and My day) should come before Phase 3 if the goal is quick results: A1 depends on it, and does not need the recorded conversations.

## 9. Operating costs

Prices read on December 22, 2026 on the suppliers' pages, in US dollars per million tokens. **Volumes are assumptions:** 8 salespeople, 21 days a month.

| Model | Input | Cached input | Output | Grouped at night |
|---|---|---|---|---|
| Claude Opus 5.6 | $4.00 | $0.20 | $20.00 | Half price |
| Claude Sonnet 5.6 | $2.00 | $0.10 | $10.00 | Half price |
| GPT-4.1 | $2.00 | $0.50 | $8.00 | Assumed half price |

| Use | Per month | Tokens in / out each | Opus 5.6 | Sonnet 5.6 | GPT-4.1 |
|---|---|---|---|---|---|
| Explanations (night) | 500 | 2,500 / 700 | $6 | $3 | $3 |
| Meeting preparation | 100 | 15,000 / 1,500 | $9 | $5 | $4 |
| E-mail drafts | 500 | 4,000 / 800 | $16 | $8 | $7 |
| Summaries (grouped) | 1,000 | 3,000 / 600 | $12 | $6 | $5 |
| Questions | 670 | 12,000 / 800 | $43 | $21 | $20 |
| Management digest | 5 | 20,000 / 2,000 | $1 | under $1 | under $1 |
| Prospect research | 50 | 30,000 / 1,500 | $8 | $4 | $4 |
| Web searches | 250 | $10 per 1,000 | $3 | $3 | $3 |
| **Total per month** | | | **about $96** | **about $49** | **about $46** |

- Without prompt caching, which would lower the cost of questions. With three times the usage: about $290 with Opus 5.6.
- Explanations and summaries grouped at night arrive the next morning. An immediate summary costs twice as much.
- Web searches are priced at the Anthropic rate in every column.
- AI features already in use are not included. The calculations and rules have no AI cost.
- Not included: development, support, taxes and exchange rate.
- **Proposed limit:** US$150 a month, with an alert at 80%. Current limits are in calls and tokens: a limit in dollars is part of A2.

**Recommended model:** start the trial of section 4.4 with Claude Opus 5.6, then compare Claude Sonnet 5.6 on the same cases. If Sales sees no difference, the cost is halved. The real figures of `ai.calls` replace this table after one month.

## 10. Decisions needed

| # | Question | Recommendation |
|---|---|---|
| 1 | Do Phase 4 before Phase 3? | Yes: rules and My day give results sooner |
| 2 | Which AI supplier for customer data? | Decide after reviewing retention and location with the person responsible for privacy |
| 3 | Accept a comparison group of 10 to 20%? | Yes, for two rules and six months, if management wants a proven profit figure |
| 4 | Who sets thresholds, weights and the target margin? | The Sales manager, with the right `crm.rules` |
| 5 | Who is in the pilot? | One or two salespeople and the Sales manager |

## 11. Risks

| Risk | Protection |
|---|---|
| Too many alerts, ignored | Limit per day, quiet period, rules corrected from the reasons given |
| A wrong text believed | Figures shown first, sources, automatic rejection of unknown amounts |
| Wrong customer | Permanent account; matches confirmed by people |
| Credit given to the AI for sales that would have happened | "Related" and "incremental" kept apart |
| Costs higher than expected | Cost per call, monthly limit |
| Privacy | Section 4.6, reviewed before A2 |
| Dependence on one supplier | Rules work without AI; two suppliers supported |

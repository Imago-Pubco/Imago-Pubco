# IMAGO: CRM audit and plan to replace HubSpot

Audit of commit `2e1eb98`, December 22, 2026, and roadmap, updated the same day with the approved single-company requirements. No production data, Business Central (BC) or HubSpot record was changed.

## 0. Status

| Word | Meaning |
|---|---|
| **Planned** | Described here, not built |
| **Implemented** | Built in the development environment |
| **Tested** | Implemented, and checked by automated tests and an end-to-end run on made-up data |
| **Deployed** | Available in production |

**Nothing in this document is deployed.** Phases 0, 1, 2 and 4 are on the GitHub branch `feat/crm`, and not on `main`:

| Phase | Commit |
|---|---|
| 0 | `f5118cc` CRM Phase 0: full price on quotes, attachment access, check of past quotes |
| 1 | `e56a18e` CRM Phase 1: permanent accounts, matching review, customer and prospect page |
| 2 | `2e81806` CRM Phase 2: opportunities, pipeline board, single-count report |
| 2, data links | `960c286` CRM: data links for the sales intelligence, nothing switched on |
| 4 | `15a0313` CRM Phase 4: tasks, My day, follow-up rules, activity log |
| 4, personal workspace | "CRM: employee identity, Outlook reading and personal workspace" |

The checks to make before production are in [PROCEDURES.md](PROCEDURES.md).

| Item | Status |
|---|---|
| Phase 0: full price on quotes | Tested |
| Phase 0: access to attachments | Tested |
| Phase 0: check of the quotes already sent | Tested on made-up data; not run on real quotes |
| Phase 0: tested production backup | Restore script tested on a local backup; not run on a production backup |
| Phase 1: permanent accounts, prospects, archiving, merging | Tested |
| Phase 1: matching review with undo | Tested |
| Phase 1: customer and prospect page | Tested with BC unavailable; not yet tested with BC connected |
| Phase 1: creating the account of every BC customer | Implemented; cannot be tested here without a BC connection |
| Phase 2: two independent statuses, board, classification | Tested |
| Phase 2: amounts, costs, margins, weighted amounts, recurring revenue, dates | Tested |
| Phase 2: CAD and USD | Tested; the USD rate is typed by a person |
| Phase 2: each dollar counted once | Tested on made-up orders and invoices; not yet tested with BC connected |
| Phase 2: link to the BC order, cost copy kept with each quote | Cost copy tested; choosing a real BC order cannot be tested here |
| Phase 2: matching open to Accounting without access to the rest of Sales | Tested |
| Phase 2: links for the sales intelligence, weekly copy of the pipeline, cost of AI calls | Tested; no intelligence feature is built |
| Phase 4: tasks for everybody, links, recurrence, reminders, delegation, comments, files, history | Tested |
| Phase 4: My day on the dashboard, list, Kanban, calendar, quick creation, notifications in IMAGO | Tested |
| Phase 4: management view by department and person | Tested on sample data; departments come from HR records |
| Phase 4: rules on quotes, opportunities, blockers, commitments | Tested; **off until somebody turns them on** |
| Phase 4: customer inactivity | Calculation tested on made-up orders; not tested with BC connected |
| Phase 3, started early: activity log, manual calls, e-mails, meetings and notes, history on the customer page | Tested |
| Employee identity, Outlook mailbox and calendar, waiting for others, departure | Tested on fictitious mailboxes and an imitation of Microsoft; not tried on the real Microsoft 365: [WORKSPACE-M365.md](WORKSPACE-M365.md) |
| Outlook button and Teams | Planned |
| Sales intelligence: AI texts, scores, other recommendations | Planned: [AI-SALES-INTELLIGENCE.md](AI-SALES-INTELLIGENCE.md) |
| BC Sandbox check | Script ready; not run, no Sandbox settings here |
| Phase 2: import of HubSpot deals | Planned |
| Rest of Phase 3, Phases 5 to 8 | Planned |

### Results of Phases 0, 1, 2 and 4

| Check | Result |
|---|---|
| Type check and build | Pass |
| Automated tests | 151 of 151 pass, 15 of them on Phase 4 and 15 on the personal workspace |
| End-to-end run, Phase 0 part | 12 of 12 pass |
| End-to-end run, Phase 1 part | 41 of 41 pass |
| End-to-end run, Phase 2 | 44 of 44 pass |
| End-to-end run, Phase 4 | All pass: visibility, delegation, recurrence, notifications, management scope, rules, activity log |
| End-to-end run, personal workspace | All pass: identity, consent, privacy, duplicates, shared mailbox, calendar, withdrawal, departure |

**Security gap found and fixed.** An administrator using "view as" could change sales data in the name of the person viewed. This view is now read-only there too, like the rest of IMAGO. The gap existed before this work; **production still has it until the release**.

**Quote pricing.** A made-up quote with two items and shipping is sent at $4,929.19, the full price: $2,639.82 + $2,289.37. The customer page, the acceptance and the production file carry the same total. The former calculation gives $1,925.53 for it.

**Attachments.** Sales and Estimating open a request's file; Accounting does not. Accounting opens its own documents; Sales does not. Someone with neither right opens nothing. A file not yet saved on a record opens only for the person who sent it.

### Check of the quotes already sent

Page **CRM › Vérification des prix** (`GET /api/sales/quotes/reconciliation`, right `sales.settings`), with an Excel export. It compares each quote with the full price of its estimate:

| Result | Meaning |
|---|---|
| Price correct | The customer received the full price |
| Too low / too high | Certain: the former calculation still gives exactly the price sent, so nothing has changed since |
| Estimate changed since | The estimate, a material or a rate changed: the difference is an indication, to check by hand |
| Quantity missing, estimate not found | Cannot be compared |

**It cannot write:** it runs in a database transaction that refuses changes. Issued quotes keep their values. The server refuses to edit, delete or bulk-replace them, even for an administrator; only their status, first viewing and the customer's answer are recorded.

**Not done yet:** the real report. The local copy holds no quotes, so it must be run in production after deployment, or here on a production backup.

**How to read this.** Items marked **NEW** do not exist yet. Every other file, table and address cited exists today. Record counts come from the local copy of IMAGO, not production. "Collection" means a named set of records in IMAGO's `docs` table.

**Scope: one company.** Pubco is the only operating company, and all its customers are already in its Business Central company. IMAGO has one customer database, one pipeline and one Business Central company. There is no company selector, and no per-company right, menu or report.

---

## 1. Summary

**IMAGO already has about half of a CRM.** Requests, quotes with online signature, BC customers, contacts, orders, a sales circuit and an imported copy of HubSpot contacts all exist. What is missing is the link between them.

The five conclusions that shape the plan:

1. **There is no shared customer identity.** Requests, quotes and production files store the customer as typed text, with no BC number. This is why the customer page cannot show them. It must be fixed first; everything else depends on it.
2. **The sales request is already an opportunity.** It has stages, an owner, blockers, history, an estimate, a quote and a production file. It should be extended (amount, probability, close date, loss reason), not replaced by a second pipeline.
3. **There is no activity log.** Calls, meetings and e-mails have nowhere to go. This is the one large new piece.
4. **Follow-ups exist but nobody is reminded.** Dates are stored; nothing sends a reminder or acts on them.
5. **HubSpot is used for deals.** 210 of the 1,011 imported contacts are linked to a deal, and IMAGO does not import deals. They must be brought over before HubSpot is switched off.

### Two existing problems to fix before any CRM work

> **Status:** both are fixed and tested in development, **not deployed**. Production still has them. See section 0.

| | Problem | Effect |
|---|---|---|
| **A** | **The price sent to the customer can be too low.** `POST /api/sales/requests/:id/send-quote` prices only the first item's base specification (`priceBreaks` in `server/sales.ts`). The estimate screen uses `itemPriceBreaks` in `src/modules/estimating/extras.ts`, which adds prepress, operations, packaging and shipping, and it adds up all items. | Test on made-up data, two items and $500 of shipping: the screen shows **$8,621.14**, the customer would receive **$3,942.92**. Any quote sent this way with several items or extras should be checked. Forecasts would inherit the error. |
| **B** | **Attachments use the wrong access right.** `GET /api/files/:id` requires `accounting.access` for every file. | A salesperson without the accounting right cannot open a request's attachments. Conversely, anyone with it can open any file whose id they know. |

---

## 2. What exists today

### 2.1 Architecture

| Layer | Today | Consequence for a CRM |
|---|---|---|
| Database | PostgreSQL: `docs` (all business records as JSON), `files` (documents), `meta`, `sessions` in `server/db.ts` | New CRM fields need no table change. Only one index exists on `docs`, so customer lookups need new ones. |
| API | `server/api.ts`: access rules per collection (`RULES`), fields only the server may write (`SERVER_OWNED`), generic routes `/api/c/:c` and `/api/c/:c/:id` | Reuse as is for new collections. |
| Loading | Screens load whole collections (`useCollection` in `src/data/db.ts`) | Fine for hundreds of records, not for a timeline of tens of thousands. The timeline needs its own paged route. |
| Validation | Schemas for Projects, Align, KPI and HR. None for sales requests. | Add one before storing amounts. |
| Live updates | `server/events.ts` | Reuse. |
| Audit log | Collection `audit` | Reuse. It is a security log, not a customer timeline. |
| Search | `src/search/searchSources.ts`, `GET /api/search` | Reuse; add new record types. |
| Assistant | `server/assistant.ts` | Reuse; add customer and pipeline tools later. |

### 2.2 Records about customers

| Record | Collection | Customer link today |
|---|---|---|
| BC customer (master) | none: read live from BC | BC number |
| Estimating client | `est.clients` | `dynamicsNo` = BC number, optional |
| Project client | `pm.clients` | Name only |
| Shipping address | `ship.addresses` | None |
| Added contact | `sales.customerContacts` | `customerNo` = BC number, required |
| HubSpot contact | `hubspotLeads` | Company name as text |
| Sales request | `sales.requests` | **Typed text** |
| Customer quote | `sales.quotes` | **Typed text** (plus request id) |
| Estimate | `est.estimates` | `clientId`, optional |
| Production file | `wo.orders` | **Typed text** (plus request, quote, estimate ids) |
| Shipping label | `ship.labels` | Address and typed PO only |
| Customer PO received | `acc.pos` | Matched to a BC order |

### 2.3 HubSpot copy (local, contact counts)

1,011 contacts: 964 with an e-mail, 723 with a company, 917 with an owner (4 owners), 641 contacted at least once, 510 in the last 12 months, 210 linked to a deal. No duplicate e-mails. Lifecycle: 787 leads, 217 opportunities, 7 customers. Only 197 have a lead status, so that field should not drive the design.

---

## 3. Gap analysis

### 3.1 Already implemented: reuse as is

| Functionality | Where |
|---|---|
| BC customer list, search, card, balances, 5-year invoices | `server/bcCustomers.ts`, `GET /api/bc/customers`, `GET /api/bc/customers/:no`, `GET /api/bc/customers/:no/activity`; `src/modules/sales/components/CustomerDashboard.tsx` |
| Quotes, orders, invoices, credit memos and shipments of a customer | `GET /api/bc/customers/:no/documents/:type`; `src/modules/sales/components/CustomerDocs.tsx` |
| Edit a BC customer with preview, confirmation and audit | `server/bcPush.ts`, `src/modules/sales/components/CustomerEditor.tsx` |
| Create a BC customer from an IMAGO client | `server/bcPush.ts` (kind `customers`), `src/modules/estimating/BcPush.tsx` |
| Request intake: public form, sales mailbox, manual | `ingestRequest` in `server/sales.ts` |
| Online quote with signature, refusal or change request | `GET /api/public/quote/:token`, `POST /api/public/quote/:token/respond` |
| Accepted quote to production file | `server/sales.ts`, collection `wo.orders` |
| BC sales orders and history | `GET /api/bc/sales-orders/overview`, `GET /api/bc/sales-orders/history`; `src/modules/sales/pages/Orders.tsx` |
| Contact import (CSV, vCard, paste) and duplicate detection | `src/modules/sales/contactImport.ts`, `src/modules/sales/contactCard.ts` |
| Projects, tasks, time and workload | `src/modules/tools/pm/schemas.ts`, `src/modules/tools/pm/pages/Projects.tsx`, `pm.projects`, `pm.tasks` |
| Document storage | `files` table in `server/db.ts`, `POST /api/sales/upload` (access corrected: problem B) |
| Access groups, individual rights, customizable menu | `server/auth.ts`, `src/layout/menuDefaults.ts`, `src/layout/menuLayout.ts` |

### 3.2 Partially implemented

| Functionality | Exists | Missing |
|---|---|---|
| Customer 360° | `src/modules/sales/pages/CustomerCard.tsx`: BC data and contacts | Requests, quotes, estimates, production, projects, activities, tasks, files |
| Opportunities | `sales.requests` | Customer and contact links, amount, probability, close date, stages before the estimate, structured loss reason |
| Pipeline | `src/modules/sales/pages/Tracker.tsx`, `src/modules/sales/components/Circuit.tsx` | Dollar values, drag-and-drop board, filters by rep and close month |
| Follow-ups | `SalesNote` with due date, `Blocker.followUpAt` | Assignee, reminders, automation, one list of everything due |
| Leads | `src/modules/sales/pages/Leads.tsx`, read-only | Assign, qualify, convert, add notes |
| Sales statistics | `salesStats` in `src/modules/sales/stores.ts` | Counts only: no dollars, no forecast, no per-rep view |
| HubSpot import | `server/hubspot.ts`: contacts, companies, owners | Deals, notes, calls, e-mails, meetings, tasks |

### 3.3 Existing, needs enhancement

| Functionality | Enhancement |
|---|---|
| Quote sending | Use the full price of every item (problem A). **Tested** |
| File access | Check the right of the record that owns the file (problem B). **Tested** |
| Sales reps `sales.reps` | Link each BC salesperson code to an IMAGO user, so ownership and BC sales can be compared |
| Contacts `sales.customerContacts` | Allow a contact with no BC customer yet (**tested**); store the HubSpot id (only its web address is stored today) |
| Estimating clients `est.clients` | Become the one IMAGO company record, readable by Sales. **Tested** |
| Loss reasons `src/modules/estimating/lost.ts` | Use for opportunities too; today a declined request only stores a note |
| Notes inside a request | Store separately: the list is rewritten as a whole, so two people saving at once can lose a note |
| Project tasks `pm.tasks` | Allow a task linked to a customer or opportunity instead of a project |
| Outlook add-in `public/addin/taskpane.js` | Add "Save this e-mail to IMAGO" (it only handles signatures today) |

### 3.4 Missing: to develop

- Activity log for calls, meetings, e-mails and notes, and the combined timeline
- Reminders and follow-up rules
- Dollar pipeline and sales forecast, with targets
- Calendar connection
- In-app notifications (only e-mail to a request's owner exists, `notifyOwner` in `server/sales.ts`)
- Consent tracking for commercial e-mail (Canada's anti-spam law)
- Merging of duplicate companies (**tested**)

### 3.5 Duplicates to consolidate

| Subject | Copies today | Keep | Then |
|---|---|---|---|
| Company | BC, `est.clients`, `pm.clients`, `hubspotLeads.company`, typed text | **BC** for customers; **`est.clients`** as the only IMAGO record | Link `pm.clients` and `ship.addresses` to it, then retire `pm.clients` |
| Contact | BC, `sales.customerContacts`, `EstClient.contacts`, `hubspotLeads`, `pm.clients` | **BC** contacts read live; **`sales.customerContacts`** for the rest | Migrate the others after review |
| BC customer screen | `src/modules/sales/pages/CustomerCard.tsx`, `src/modules/estimating/pages/BcCustomerSheet.tsx` | The Sales page | Replace the second with a link |
| Customer quote | `sales.quotes`, estimating proposal (`src/modules/estimating/proposalDoc.ts`), BC quotes | `sales.quotes` to send, the proposal as its layout | One price calculation for both |
| Win/loss status | `est.estimates.status`, `sales.requests.stage` | The request's stage | The estimate follows it; an estimate without a request can create one |
| BC orders | `bc.salesOrders` (synced copy, Accounting), live reading (Sales) | Live reading | Review when Accounting is rebuilt |
| Tasks | `pm.tasks`, `align.tasks`, `tools.tasks`, notes in `sales.requests`, tasks in `wo.orders` | **`pm.tasks`** for CRM work | Migrate request follow-ups. Align (goals) and production steps keep their own purpose |

---

## 4. Proposed features

### 4.1 Customer 360°

One page per company, customer or prospect, built on `CustomerCard.tsx` at its current address `/sales/customers/:no`.

| Section | Reuse | Change |
|---|---|---|
| Header: rep, credit, blocked status, balance | `GET /api/bc/customers/:no` | Add IMAGO owner and next step |
| Sales dashboard | `CustomerDashboard.tsx` | None |
| Contacts | `CustomerContacts.tsx`, `sales.customerContacts` | Show role and last contact |
| Opportunities and quotes | `sales.requests`, `sales.quotes` | Filter by company |
| Estimates | `est.estimates` | Filter by `clientId` |
| Orders, invoices, shipments | `CustomerDocs.tsx` | None |
| Production | `wo.orders` | Filter by company |
| Projects | `pm.projects` | Through the linked `pm.clients` |
| Tasks | `pm.tasks` | Filter by company |
| Documents | `files` | List those attached to the records above |
| Timeline | see 4.2 | **NEW** |

**Status:** requests, quotes, estimates, production files and contacts are **tested**. The page works for a prospect and when BC does not answer. Owner, projects, tasks, documents and timeline are planned.

The endpoint `GET /api/crm/accounts/:id/overview` gathers the IMAGO part in one call. BC sections keep loading separately, so a slow BC does not block the page. Each section still respects its own access right.

### 4.2 Universal timeline

**Principle: existing events are read, never copied.** Only what has no home today is stored.

| Event | Source |
|---|---|
| Stage changes | `sales.requests.history` |
| Quote sent, opened, signed, declined | `sales.quotes` (`sentAt`, `viewedAt`, `response`) |
| Estimate created, approved | `est.estimates.history` |
| Production progress | `wo.orders.history` |
| Label printed, shipped | `ship.labels` (after a customer link is added) |
| BC orders, invoices, shipments | BC reading above |
| Customer PO received | `acc.pos` |
| **Calls, meetings, e-mails, notes** | **NEW** collection `crm.activities` |

- **NEW** `GET /api/crm/accounts/:id/timeline`: paged, filtered by type, person and date, built on the server.
- **NEW** component `Timeline.tsx`, also shown in `src/modules/sales/pages/RequestDetail.tsx` in place of its separate notes and history cards.
- Text entry reuses `src/components/richtext/RichTextEditor.tsx`.

### 4.3 Opportunities and pipeline

**Status: tested (Phase 2).** Page **CRM › Pipeline**. `sales.requests` is the opportunity. Numbers (REQ-…), history and links are kept.

**One record, two independent statuses.**

| Field | Says | Values |
|---|---|---|
| `commercialStage` | Where the sale stands | `qualification`, `proposal_prep`, `proposal_sent`, `negotiation`, `won`, `lost` |
| `operationalStage` | Where the work stands | Today's stages, unchanged: `received` → `estimating` → `review` → `quote_ready` → `with_client` → `accepted` → `production`, or `declined`. Empty while no work has started |

Rules:

- **Neither status changes the other.** Each has its own history, its own rights and its own address on the server.
- **IMAGO suggests, a person decides.** When a quote is sent or signed, the opportunity shows "Move to Proposal sent?" or "Mark as won?". Nothing moves by itself.
- **Today's operations are kept.** `stage` stays in place and always holds the same value as `operationalStage`, so the circuit, estimate, quote, production and existing reports work unchanged. It is removed only once nothing reads it.
- **An opportunity can exist before any estimate.** The estimate is created when work starts (`received`), as today.
- **Existing requests** receive a first commercial stage from their current stage, after a preview. Until then they are listed apart and not counted.
- **A lost sale needs a reason; reopening a won or lost sale needs a note.**
- The commercial board uses `commercialStage`; Suivi keeps using `operationalStage`.

**Classification** (`opportunityType`, one value, required for a new opportunity): new customer, new product, repeat business, cross-selling, upselling, contract renewal, customer reactivation. IMAGO proposes a value from the customer's history; the salesperson confirms.

| Need | Reuse or extend |
|---|---|
| Model | `src/modules/sales/types.ts` (`SalesRequest`) |
| Operational stage changes | `POST /api/sales/requests/:id/transition`, `moveRequest` in `server/sales.ts`: unchanged |
| Creation without an estimate, stages, amounts | `server/opportunities.ts`, `createOpportunity` in `server/sales.ts` |
| Rules and calculations | `src/modules/sales/opportunities.ts` |
| Board and report | `src/modules/sales/pages/Pipeline.tsx`; Suivi and the circuit are unchanged |
| Loss reasons | `src/modules/estimating/components/LostReasonModal.tsx`, `src/modules/estimating/lost.ts` |

### 4.4 Tasks and automated follow-ups

**Status: tested (Phase 4).** Module **Tasks** (`src/modules/tasks`, `server/tasks.ts`, `server/taskRules.ts`), and **My day** on the dashboard. What was built differs from the first idea below on these points: My day is part of the dashboard, not a page; no e-mail draft is made; the rules on new leads and on quotes not opened are not built; a customer's inactivity gives a recommendation, not a task.

**Tasks** use `pm.tasks` with an optional project. `server/pmGuard.ts` must accept tasks without a project, and Sales users need access to their own tasks without the full Projects right (`tools.pm.access`). Time tracking and billing stay reserved for project tasks. A **NEW** "My day" page lists what is due.

**Follow-up rules** run on the server on a timer, like `startSalesMailboxTimer` in `server/sales.ts`. Suggested starting set:

| When | IMAGO does |
|---|---|
| Quote not opened after 3 days | Task to the owner |
| Quote opened, no answer after 5 days | Task, with a draft e-mail |
| Quote expires in 5 days | Task |
| Open opportunity without activity for 14 days | Task |
| Blocker follow-up date reached | Reminder |
| New lead not handled after 1 day | Reminder to the owner, then the manager |
| Usual customer with no order for longer than its normal interval | Task to the rep |

**Safeguard:** rules create tasks and drafts. **No e-mail goes to a customer without a person sending it.** Automatic sending can be decided later, rule by rule, once consent is tracked. Sending reuses `sendMail` in `server/mail.ts`, with new texts in `mail.templates`.

### 4.5 Financial intelligence and forecast

**Status:** the fields and the single count are **tested** (Phase 2); targets, the three forecast views and the comparison with BC are planned (Phase 5).

| Field | How it is obtained |
|---|---|
| Estimated revenue | Full price of the estimate (`customerPrices`); typed before an estimate exists |
| Estimated cost | Cost of the same estimate and quantity (`itemPriceBreaks`); typed before that |
| Estimated gross profit | Revenue − cost |
| Estimated gross margin | Gross profit ÷ revenue; empty when revenue is zero |
| Probability | Per commercial stage, can be changed with a reason. Starting values, to confirm with Sales: 10, 25, 50 and 75% |
| Weighted revenue | Revenue × probability |
| Weighted gross profit | Gross profit × probability |
| Annual recurring revenue | Recurring amount × periods per year |
| One-time revenue | Revenue that does not repeat, entered apart from recurring revenue |
| Capital investment required | Typed; shown beside the margin, never deducted from it |
| Expected closing date | Typed; every change is kept |
| Expected invoicing dates | List of dates and amounts whose total equals the revenue |
| Transaction currency | The currency of the deal |
| CAD value | Amount × exchange rate, with the rate and its date kept |

**Currency.** Reports are in CAD. An open opportunity uses the current rate; the rate is frozen when it is won. A person with the right types the USD rate and its date in Pipeline; the source to use (bank, Bank of Canada) must be confirmed. The report can be shown in CAD or in USD. Quotes are always sent in CAD.

**Access.** Amounts are kept apart from the request, in `crm.deals` and `crm.quoteCosts`, which the general data address never serves. The server sends each person only what their rights allow: nothing, the amounts of their own opportunities, costs and margins, or everything. Forecast by rep is for managers.

**No double-counting.** One sale moves through four forms: opportunity → accepted quote → confirmed order → invoice. They are linked in a chain, and **each dollar is counted once, at the furthest step it has reached**:

| Line of the report | Counted |
|---|---|
| Invoiced | Invoices of the chain |
| Ordered, not invoiced | Order total − its invoices |
| Accepted, not ordered | Accepted quote, only if no BC order is linked |
| Open pipeline | Opportunity, only if no quote is accepted |

Example: a $100,000 opportunity, quote accepted at $96,000, ordered at $96,000, $40,000 invoiced. The report shows $40,000 invoiced and $56,000 on order: $96,000, not $332,000.

- Only one quote per opportunity counts; replaced versions and other quantities never do.
- A credit memo reduces the invoiced amount, when BC ties it to an invoice (to check on the Sandbox).
- A BC order belongs to one opportunity only.
- When BC cannot be read, the order counts at the amount confirmed when it was linked.
- A BC order linked to no opportunity appears on its own line, and is never added to the pipeline.
- Lost opportunities count for nothing.

**Forecast.** Three views (committed, probable, best case), by expected month and rep, compared with BC invoices (`GET /api/bc/sales-orders/history`). Probabilities are set by hand first, then replaced by real results after about six months. Display reuses `CustomerDashboard.tsx` charts, `src/components/Kpi.tsx` and `src/modules/sales/components/Widgets.tsx`.

### 4.6 Profitability: estimated versus actual

**Status:** the links are **tested** (Phase 2), except choosing a real BC order; the report is planned (Phase 8). The links are created early, because a link missing at the time of the sale is hard to rebuild later.

```
account ── opportunity ── estimate (frozen when quoted) ── quote ── production file ── BC order ── BC invoices
                                                                        │
                                              materials bought · time · waste · freight
```

| Link or cost | Today | To add |
|---|---|---|
| Opportunity → estimate, quote, production file | Exists | None |
| Estimate as it was when quoted | Kept in `crm.quoteCosts` for each quote sent from Phase 2 on, by quantity and item, hidden from the customer and from people without the right | Older quotes have none: it cannot be rebuilt with certainty |
| Production file → BC order | `bcOrder` on `wo.orders`, chosen from the customer's orders by a person | None |
| BC order → invoices | In BC | Read, never copied |
| Materials bought | `pur.requisitions` carry the production file | Actual price paid, by line |
| Waste | Job card of each operation | None |
| Labour and machine time | Hours and crew per operation on the job card (`spentH`, `crew`), where people fill them in | Hourly costs kept with the estimate copy; check how completely hours are entered |
| Freight | `ship.labels` | Link to the production file |

A cost that is missing is shown as missing, never as zero.

### 4.7 Customer intelligence

**Status: planned** (Phase 5). Calculated from up to five years of BC invoices plus IMAGO requests. Starting definitions, to adjust with Sales:

| Measure | Definition |
|---|---|
| Purchasing frequency | Median days between orders, with at least four orders |
| Predicted reorder | Last order + median interval, shown as a range; none when purchases are irregular |
| Declining sales | Last 12 months at least 20% below the 12 months before |
| Inactivity | No order for twice the usual interval, or 12 months when there is no pattern |
| Retention | Share of last year's buyers who bought again this year |
| Cross-selling | Product families bought by similar customers and not by this one |

Each result shows the figures behind it. Results create suggestions and tasks, never e-mails to customers. Cross-selling depends on product families being filled in on BC items, which must be checked.

---

## 5. Data architecture

### 5.1 One identity

```
BC customer (master) ── number ──┐
                                 ▼
                    est.clients = IMAGO account (its id = accountId)
                    (customer if it has a BC number, otherwise prospect)
                                 │ accountId
     ┌───────────┬───────────────┼───────────────┬──────────────┐
  contacts   opportunities   estimates       activities       tasks
  sales.     sales.requests  est.estimates   crm.activities   pm.tasks
  customer        │          (clientId)         (NEW)
  Contacts        ├── sales.quotes
                  └── wo.orders
```

**Status: tested.**

- **One permanent `accountId` per customer or prospect.** It is the existing `id` of the `est.clients` record, so no new customer table and no second number. It does not change when the name changes, nor when a prospect becomes a BC customer.
- **BC stays the owner** of name, address, terms, credit and balance. IMAGO's copies are for display.
- **Existing addresses still work.** `/sales/customers/:no` opens the same page and finds the account behind the BC number. A prospect opens at `/sales/accounts/:id`; once it has a BC number, that address leads to the customer page.
- **Prospects have the full page:** contacts, requests, estimates, quotes and production files.
- **Every BC customer gets one account**, with its number and name: when its page is first opened, or for all at once with a button in the matching review.
- **One BC number belongs to one active account**, enforced by the server and by the database. If existing clients already share a number, IMAGO still starts, and the database rule begins once they are merged.
- **Accounts are archived, never deleted.** BC customers cannot be archived in IMAGO.
- **A merge rewrites nothing.** The old id leads to the account kept, and the merge can be undone. Two BC customers cannot be merged.
- BC numbers, HubSpot ids and all existing record ids are kept.

### 5.2 Fields to add

| Collection | Fields | Status |
|---|---|---|
| `est.clients` | `archived`, `archivedAt`, `mergedInto` | Tested |
| `est.clients` | `ownerId`, `domains`, `industry` | Planned |
| `sales.customerContacts` | `accountId`; `customerNo` becomes optional | Tested |
| `sales.customerContacts` | `hubspotId`, `lifecycle`, `ownerId`, `consent` | Planned |
| `sales.requests`, `wo.orders` | `accountId`, `accountLink` (who confirmed, when, why) | Tested |
| `est.estimates` | `accountLink`; the account is the existing `clientId` | Tested |
| `sales.requests` | `commercialStage`, `operationalStage`, `commercialHistory`, `opportunityType`, `lost` | Tested |
| `crm.deals` | The amounts and dates of 4.5, one record per request | Tested |
| `crm.quoteCosts` | Copy of the estimate's costs (4.6), one record per quote | Tested |
| `wo.orders` | `bcOrder` | Tested, except with BC |
| `sales.requests` | `contactId`, `originRecommendationId` | Tested on the server; no screen yet |
| `sales.requests` | `hubspotDealId` | Planned |
| `ship.labels`, `pm.clients`, `ship.addresses` | `accountId` | Planned |
| `pm.tasks` | `accountId`, `requestId`, `recommendationId` | Tested on the server; no screen yet |
| `pm.tasks` | `projectId` optional, `remindAt` | Planned |
| `sales.reps` | `userId`, `targets` | Planned |

The BC number is stored on the account only, not copied on each record, so it cannot become out of date. A quote's account is that of its request: issued quotes are not modified.

Typed names remain as they were at the time. `accountId` and `accountLink` are in `SERVER_OWNED`, so only the server changes them; so are both stages, the type, `lost` and `bcOrder`.

**Collections added by the CRM:** `crm.deals` and `crm.quoteCosts` (amounts and costs, apart so that they can be protected). Also `crm.snapshots` (open pipeline, weekly), `ai.calls` (model and cost of each AI call) and `crm.recommendations` (empty until the rules exist). Planned: `crm.activities` and `crm.rules` (follow-up rules).

**Indexes** on `docs` for `accountId`, `clientId`, `requestId`, `estimateId` and `dynamicsNo` (tested); activity date in Phase 3.

### 5.3 Linking existing records

**Status: tested.** In **CRM › Correspondances**, right `sales.accounts.match`:

1. The server proposes an account: client chosen on the linked estimate, then same e-mail, same company domain, same name. Public mailboxes such as Gmail are ignored.
2. Proposals are certain, probable or without a proposal. Only the certain ones are ticked in advance.
3. **A person confirms.** Nothing is linked automatically.
4. Only the link is written. The typed name stays, the action is in the audit log, and each link can be undone.
5. An estimate or production file that belongs to a request follows that request, so it is not listed twice.

A salesperson can also link a request from its own page, or choose the account when creating it. Requests from the public form or by e-mail arrive without an account.

---

## 6. Integrations

### Business Central

- One company: Pubco, set by `BC_COMPANY_ID`.
- Reading stays read-only. Writing stays limited to "Push to BC": right `bc.push`, preview, confirmation, audit.
- BC opportunities and activities are **not** used: IMAGO holds the CRM.
- A prospect becomes a BC customer through the existing push, normally when the first quote is accepted.

### HubSpot: one direction, then off

1. **Extend the import** to deals, then notes, calls, meetings, e-mails and tasks. The key needs more read rights; the exact list must be checked in HubSpot.
2. **Protect the data.** Every import replaces the whole `hubspotLeads` collection (`replaceAll`). Nothing entered in IMAGO may be stored there. It stays a mirror; IMAGO contacts go in `sales.customerContacts`.
3. **Run in parallel** for a short period: HubSpot read-only for the team, IMAGO as the place to enter data.
4. **Check** counts and totals per owner and stage, export everything from HubSpot as an archive, then remove the key.

To list first: any HubSpot forms on the website, tracking code, e-mail campaigns, meeting links and automations. They are not visible from IMAGO.

### Microsoft 365

| Need | Today | Proposal |
|---|---|---|
| Sales requests by e-mail | Shared mailbox reading (`syncSalesMailbox`) | Keep |
| Save a customer e-mail | Not possible | Button in the existing Outlook add-in: the person chooses each e-mail |
| Automatic e-mail capture | Not possible | Optional, later, restricted to named mailboxes |
| Meetings | Not connected | Calendar reading, needs approval from your Microsoft 365 administrator |
| Documents | Stored in `files` | Keep. SharePoint would be a second repository |

The add-in is recommended first: it needs no access to whole mailboxes and avoids collecting personal e-mail.

---

## 7. Navigation

The module keeps its address (`/sales`), its name "CRM" and its rights. Existing links continue to work.

| Menu | Content | Origin |
|---|---|---|
| **My day** | Tasks, follow-ups, recent answers | **NEW** page |
| **Pipeline** | Board and report by commercial stage | Built. Suivi and Demandes stay as they are, for the work |
| **Correspondances** | Matching review | Built, a page of its own |
| **Clients** | Customers and prospects | Existing, extended |
| **Contacts** | All contacts, including leads | Leads, extended |
| **Commandes** | BC orders | Unchanged |
| **Prévisions** | Forecast and targets | **NEW** page |

"Nouvelle demande" becomes a button on every page. "Formulaire public" moves with follow-up rules and stages to the module's settings.

**Rights of the CRM**, given in **Administration › Groupes d'accès**, to a group or to one person. No name is written in the code.

| Right | Allows |
|---|---|
| `sales.opportunities.edit` | Create, classify and move opportunities |
| `sales.amounts.view` | See the amounts of one's own opportunities |
| `sales.forecast.all` | See the amounts of all reps |
| `sales.costs.view` | See costs, profits and margins |
| `sales.opportunities.settings` | USD rate, probabilities, first stage of existing requests |
| `sales.accounts.match` | Confirm matches and merge accounts; works without any other Sales right |

A group that already holds all of Sales (`sales.*`) receives these rights, including costs: review it before the release. Planned: `crm.activities`, `crm.rules`. Two rules:

- Anyone with `sales.access` sees all accounts and requests (decision 3).
- `sales.requests` is also readable by Estimating and Production. Amounts and probability are not on that record, so they do not receive them (4.5).

---

## 8. Phased plan

Each phase is usable alone and can be released separately.

| Phase | Content | Size | Status | Done when |
|---|---|---|---|---|
| **0. Foundations** | Problems A and B, check of the quotes sent, tested production backup | S | Tested, except the production backup and the real report | The price sent equals the price on screen; past quotes are reviewed |
| **1. Identity and 360°** | Permanent accounts, prospects, matching review, indexes, customer page | L | Tested in development; BC part to test | A customer's requests, quotes and production appear on its page |
| **2. Opportunities** | Two statuses, classification, financial fields, single-count chain, BC order link, cost copy, loss reasons, board, HubSpot deals | L | Tested in development; BC part to test; HubSpot deals planned | The team can run its pipeline in IMAGO |
| **3. Activities** | Activity log, timeline, Outlook button, HubSpot history | L | Log and history on the customer page tested; Outlook button and HubSpot history planned | A call or e-mail is found on the customer's page |
| **4. Follow-ups** | Tasks, My day, rules, reminders | M | Tested in development; inactivity to test with BC | No sent quote goes without a follow-up |
| **5. Forecast and customer intelligence** | Weighted revenue and profit, CAD reports, targets, comparison with BC, measures of 4.7 | L | Planned | The monthly forecast is read in IMAGO |
| **6. HubSpot off** | Parallel run, checks, archive, key removed | S | Planned | Nobody needs HubSpot |
| **7. Clean-up** | Retire `pm.clients`, second customer screen, old follow-up notes | M | Planned | One place per subject |
| **8. Profitability** | Estimated versus actual by production file, customer and product | L | Planned | The real margin of a finished job is known |

**Sales intelligence** is built on these phases, not beside them: steps A0 to A5 of [AI-SALES-INTELLIGENCE.md](AI-SALES-INTELLIGENCE.md), section 8. A0 is tested. A1, rules without AI, uses the tasks and My day of Phase 4 and the measures of 4.7. The follow-up rules of 4.4 and the recommendations are one engine.

### Before Phases 0, 1, 2 and 4 go to production

0. Bring `main` into `feat/crm` and run all the checks again on the combined code: `main` has moved since.
1. Take and test a backup, run the BC Sandbox check and prepare the review of the quotes: [PROCEDURES.md](PROCEDURES.md).
2. Give `sales.accounts.match` to one person in Sales and one in Accounting. Administrators already have it. The person in Accounting needs no other Sales right.
   Give the Pipeline rights (section 7).
3. Deploy, then run the price check and review the results.
4. Open one BC customer to test the BC part, then create the missing accounts.
5. Confirm the matches.
6. In Pipeline, type the USD rate, confirm the probabilities, then review and apply the first stage of the existing requests.
7. Give the task rights: `tasks.team` to managers (their department), with `tasks.team.all` for all departments, `tasks.team.edit` to reassign, `tasks.rules` to the person in charge of the rules. Check that each person has a department in HR.
8. In Tasks › Follow-up rules, read the preview, choose who receives what has no owner, then turn the rules on. Begin with a low daily maximum.

**In every phase:** new fields are optional, old data stays readable, migrations are tested on a copy with a preview, and a backup is taken before release. New features can be limited to a pilot group through access rights.

---

## 9. Risks

| Risk | Protection |
|---|---|
| A record linked to the wrong customer | Human review, undo, history of links |
| The same sale counted twice | One chain per sale, counted at its furthest step (4.5) |
| Commercial status out of step with the work | Suggestions on each quote event; list of differences |
| HubSpot import erases IMAGO work | Mirror kept separate from IMAGO contacts |
| Slow pages as activities grow | Indexes and paging from phase 1 |
| Two people editing the same request | Activities and tasks stored as separate records |
| Unwanted e-mail to customers | People send, not rules; consent recorded |
| Privacy (Law 25) | E-mails saved one by one, retention period to define, access rights per type |
| Low adoption | Pilot with one or two reps before HubSpot becomes read-only |

---

## 10. Decisions

The recommendations below were confirmed on December 22, 2026.

| # | Question | Decision |
|---|---|---|
| 1 | Use the sales request as the opportunity? | Yes: avoids a second pipeline |
| 2 | Use the estimating client as the company record? | Yes: avoids a new customer database |
| 3 | Do reps see all accounts or only their own? | All accounts; forecast by rep limited to managers |
| 4 | How are e-mails saved? | Outlook button, chosen by the person |
| 5 | How much HubSpot history? | All deals; notes, calls and e-mails of the last 24 months; the rest in an archive |
| 6 | Who confirms customer matches? | One person from Sales and one from Accounting |
| 7 | How many companies does IMAGO manage? | One: Pubco |
| 8 | One status or two? | Two independent fields on one record: `commercialStage` and `operationalStage` |
| 9 | What identifies a customer or prospect? | The permanent `accountId`; BC number addresses keep working |

## 11. Limits of this audit

- Business Central was not read: the local copy of IMAGO has no connection to it.
- Production was not opened. Real volumes and the number of unlinked records must be measured before the matches are confirmed.
- Which HubSpot features the team uses beyond contacts and deals is unknown.
- Problem A was reproduced with IMAGO's own price functions on made-up data, not on a real quote.
- Phases 1 and 2 were tested without BC. Their BC part is limited to reading.

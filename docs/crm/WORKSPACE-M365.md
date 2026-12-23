# IMAGO: employee identity, Microsoft 365 and the personal workspace

Audit, gap analysis and activation steps. December 22, 2026, branch `feat/crm`. The words planned, implemented, tested and deployed have the meaning given in [CRM-AUDIT.md](CRM-AUDIT.md), section 0. **Nothing here is deployed.**

Everything was built and tested with fictitious employees and mailboxes, and with an imitation of Microsoft running on the development computer. **Nothing has been tried against the real Microsoft 365.** No Microsoft permission was changed, no e-mail was sent and no employee mailbox was opened.

## 1. What exists, what this step adds, what remains

| Subject | Before this step | Added in this step (tested) | Remaining |
|---|---|---|---|
| Sign-in | IMAGO username and password | Unchanged | Sign in with the Microsoft account |
| User ↔ HR record | Guessed from e-mail or name | Permanent link, confirmed by a person | Confirm the real employees |
| Manager | Free text in the HR record | Link to the manager's IMAGO account, every level below, loops refused | Same |
| User ↔ BC salesperson code | Sales rep list matched by e-mail | One code per user, used by the follow-up rules | Same |
| User ↔ Microsoft account | None | Tenant ID and object ID; one account per user; never replaced silently | Connect the real tenant |
| Employees without a mailbox | Not foreseen | Marked as such; tasks, calendar and My day work | Reach shared mailboxes without a Microsoft account |
| Home | My day, tasks, Align meetings | Outlook meetings, unread count, suggestions, waiting for others, team totals | Chosen order of the blocks |
| My inbox | None | Last 50 messages received and sent, personal or shared | Search, older messages |
| E-mail → action | Sales mailbox makes requests | Task, follow-up, customer activity, project task, each linked to the conversation | Button inside Outlook |
| My calendar | Align meetings only | Outlook and Align meetings and deadlines by week, Toronto time | Creating or answering a meeting |
| Meeting reminder | None | In the IMAGO bell, 10 minutes before | Teams or phone notification |
| Four kinds of responsibility | Mine and delegated | Commitments made and answers awaited, with their own screens | |
| Suggestions | Rules on quotes and opportunities | Unanswered e-mail, silence, promise, answer received; fixed rules, no AI | AI detector (section 5) |
| Team | Team screen by department | Also direct and indirect reports | |
| Departure | Deactivate the account | One window: close, erase the access, hand over tasks and team | Automatic reaction when Microsoft disables an account |
| Teams | None | None | Notifications, tab |

The existing Microsoft connections are reused where they fit and left untouched:

- **Business Central, accounting and sales mailboxes** (`server/ms.ts`): the application reads them with its own rights. Unsuitable for personal mailboxes, since such rights would open all of them.
- **Gestion O365**: gives the list of Microsoft accounts to administrators who already have that right.
- **Outlook add-in**: signatures only today. Its Microsoft sign-in check can serve the future button "Add to IMAGO".
- **Tasks**: still the single `pm.tasks`. Nothing was duplicated.

## 2. How it works

| Part | Where |
|---|---|
| Identities | `core.identities`, `server/identity.ts`; page **Administration › Identités** |
| Reading Outlook | `server/m365.ts`, read only |
| Demonstration mailboxes | `server/m365Demo.ts`, refused in production |
| Addresses and departure | `server/workspace.ts` |
| Detection rules | `src/modules/workspace/model.ts` |
| Screens | `src/modules/workspace/`: Courriels, En attente des autres, Calendrier |

**One e-mail, one task.** The database refuses a second open task for the same e-mail, even when two colleagues of a shared mailbox click together. An e-mail the sales mailbox already turned into a request is recognised in a personal mailbox too, for requests created from this version on.

**My day copies nothing.** It reads tasks, meetings, approvals and e-mail each time. An Outlook failure leaves the rest of the page in place.

## 3. Privacy

| Rule | How |
|---|---|
| A mailbox is private | Only its owner reads it. No manager or administrator can, not even through "view as" |
| Microsoft decides | IMAGO reads as the person. A shared mailbox needs membership in IMAGO **and** the access in Microsoft 365 |
| A person adds a shared mailbox themselves | **Tâches › Courriels › Ajouter une boîte** (`live` mode). IMAGO opens it once as the person: added only if Microsoft agrees. The address of an IMAGO user or employee is refused, even if that colleague shared their mailbox. An administrator can turn a mailbox off for everybody |
| Little is stored | A task keeps the subject, sender, date, folder and link. Never the text. The message list stays in memory for one minute |
| Colleagues see the task only | Subject, sender and link are hidden from everybody outside the mailbox, including in project screens and the export |
| The person chooses the words | A customer activity contains the text typed, not the e-mail |
| Private items | Text of a private message and title of a private event are never shown |
| Tokens | Encrypted in the database with `SETTINGS_KEY`, never sent to the browser; short-lived ones stay in memory |
| Withdrawal | By the person, by the administrator, on departure, on the HR end date, or when Microsoft refuses |

**To know before use:** the title of a task is visible to the people concerned, and it starts with the sender's name and the subject. The person can change it before creating the task.

## 4. Microsoft permissions to approve

Create a **separate** app registration, for Pubco's tenant only. Do not add these rights to the Business Central one.

| Microsoft Graph permission | Type | Why |
|---|---|---|
| `openid`, `profile`, `offline_access` | Delegated | Recognise the person and stay connected |
| `User.Read` | Delegated | Their own address |
| `Mail.Read` | Delegated | Their own messages, read only |
| `Calendars.Read` | Delegated | Their own calendar, read only |
| `Mail.Read.Shared` | Delegated | Asked only when a person adds a shared mailbox, or belongs to one |

No permission to write, send or read every mailbox is requested.

**Administrator consent.** By Microsoft's reference these delegated permissions do not in themselves demand an administrator. The tenant's consent policy can, and Microsoft has been tightening its recommended policy for mail and calendars. Plan for an administrator to approve them once for the organisation. This must be confirmed in Pubco's tenant; `Mail.Read.Shared` was not confirmed in the pages read.

Sources: [Microsoft Graph permissions reference](https://learn.microsoft.com/en-us/graph/permissions-reference), [Manage app consent policies](https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/manage-app-consent-policies), [Question on notice MC1163922](https://learn.microsoft.com/en-us/answers/questions/5572742/clarification-on-mc1163922), [Standard users and Mail.Read](https://learn.microsoft.com/en-us/answers/questions/5806286/standard-users-cannot-access-microsoft-graph-mail), [Scopes and permissions](https://learn.microsoft.com/en-us/entra/identity-platform/scopes-oidc).

### Activation, once approved

1. The Microsoft administrator creates the registration, with the Web redirect address `<APP_URL>/api/workspace/microsoft/callback` and the permissions above, and grants consent. Restrict it to a pilot group with "User assignment required".
2. The server administrator sets `M365_MODE=live`, `M365_TENANT_ID`, `M365_CLIENT_ID` and `M365_CLIENT_SECRET`. `APP_URL` and `SETTINGS_KEY` must be set too. The secret goes straight into the server settings, never into a chat or the repository.
3. In **Administration › Identités**, confirm each employee's HR record, manager and code.
4. Give the right `tasks.mail` to two or three volunteers. Each one connects their own mailbox.
5. Check with them: own messages only, shared mailbox, a private event, disconnecting, then the departure of a test account.
6. Extend to the others.

To stop everything: `M365_MODE=off`. Tasks remain.

## 5. AI: prepared, not built

Today's suggestions come from fixed rules, in French and English. They look at messages of the last weeks and miss promises phrased unusually. A person confirms each one; nothing is created or closed by itself.

An AI detector would plug into the same place (`Detector` in `src/modules/workspace/model.ts`) and return the same suggestions. It would receive only what `reduce` lets through: at most 100 recent messages, the first lines the person wrote or received, without addresses, private messages, automatic messages or quoted text. Before it is turned on: approval of the provider and of this content, a notice to employees, a cost limit, and a measure of its mistakes on volunteers' messages. No AI provider receives anything today.

## 6. What remains, in the order proposed

| Step | Effort | Depends on |
|---|---|---|
| 1. Pilot on the real Microsoft 365 | S | Section 4 |
| 2. "Add to IMAGO" button in Outlook | M | Step 1 |
| 3. Sign in with Microsoft, keeping passwords for employees without an account | M | Decision on multi-factor sign-in |
| 4. Nightly check of disabled Microsoft accounts | S | Read access to the directory, administrator consent |
| 5. Notifications in Teams | M | Administrator consent |
| 6. AI detector, on volunteers | M | Section 5 |
| 7. Immediate updates instead of reading on demand | M | Public address reachable by Microsoft |
| 8. Shared mailboxes for people without a Microsoft account | M | Exchange access limited to named mailboxes |
| 9. Replying from IMAGO | L | Permission to send; to decide separately |

Business Central orders and approvals already reach My day only through the existing IMAGO modules. Orders at risk and overdue invoices would be added with the sales intelligence steps of [AI-SALES-INTELLIGENCE.md](AI-SALES-INTELLIGENCE.md).

## 7. Limits

- Reading is on demand: the unread count and suggestions are those of the last time a page was opened.
- Suggestions use the last 50 messages received and the last 50 sent.
- For a message sent to several people, only the first recipient is shown as the person awaited.
- If someone leaves, a successor sees their tasks but not the linked e-mails. Access to a former employee's mailbox is arranged in Microsoft 365.
- Disabling a Microsoft account does not close the IMAGO account yet (step 4). Microsoft stops the mailbox access; the IMAGO password keeps working until the departure is recorded.

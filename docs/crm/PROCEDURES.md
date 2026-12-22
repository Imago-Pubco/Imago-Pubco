# CRM: checks before production

Three procedures, in this order. None of them writes to Business Central (BC), to HubSpot or to the live database.

| Procedure | Status |
|---|---|
| 1. Restoring a production backup | Script tested on a local backup; **not run on a production backup** |
| 2. Business Central on the Sandbox | Script ready, its refusals tested; **not run: no Sandbox settings here** |
| 3. Reviewing the quotes already sent | Page tested on made-up quotes; **not run on real quotes** |

---

## 1. Restoring a production backup

**Why.** A backup that was never restored is not proven. This is required before any CRM release.

**Who.** The person who manages the server. **Time.** A few minutes, plus the size of the database.

1. On the server, take a backup. This only reads the live database:

   ```
   sudo docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' | gzip > backups/imago-test.sql.gz
   ```

2. Right after, note the live counts. This only reads too:

   ```
   sudo docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" "$POSTGRES_DB" -c "select collection, count(*) from docs group by 1 order by 1"'
   ```

3. Restore into a throwaway database:

   ```
   sudo bash deploy/restore-test.sh backups/imago-test.sql.gz
   ```

The script starts a separate PostgreSQL without any network, restores the file into it, checks it, then removes it. It does not know the address or the password of the live database. It prints counts, never the content of a record.

**Passed when:**

- [ ] The last line is `RESTORE TEST PASSED`.
- [ ] The counts match those of step 2. A small difference on `audit` or `sessions` is normal: people were working.
- [ ] "Last change in the backup" is the time of the backup.
- [ ] The duration is noted: it is how long a real restore would take.

Date: ____________ By: ____________ Duration: ____________ Result: ____________

The backup holds customer and employee data. Keep it on the server, or delete it after the test.

---

## 2. Business Central on the Sandbox

### 2.1 Settings

Create the file `.env.bc-sandbox` at the root of the project. Git ignores it: it is never sent to GitHub. Never paste its content in a chat or an e-mail.

```
MS_TENANT_ID=
MS_CLIENT_ID=
MS_CLIENT_SECRET=
BC_COMPANY_ID=
BC_ENVIRONMENT=
```

- `BC_ENVIRONMENT` is the exact name of the Sandbox. The script refuses to start if it contains "prod", or if it does not contain "sandbox", "test", "uat" or "dev".
- `BC_COMPANY_ID` is Pubco's company **in the Sandbox**: check it, it can differ from Production.
- The production `.env` is not used and does not change.

### 2.2 Automatic checks, read only

```
node --env-file=.env.bc-sandbox server/checks/bcSandbox.ts
```

| # | Check |
|---|---|
| 1 | The company is Pubco and exists in this Sandbox |
| 2 | Each section of a customer card can be read |
| 3 | Open orders: complete list, no order twice |
| 4 | Orders invoiced over 3 years: complete list |
| 5 | Credit memos carry the invoice number, date, amount before tax and status |
| 6 | Order book: no order twice; lists orders invoiced above their total or credited beyond their invoices |
| 7 | An order opens by its number |
| 8 | An unknown order number is answered without an error |

**Check 5 matters most.** The report deducts credit memos through the invoice they correct. A credit memo without an invoice number is not deducted: count them, and decide with Accounting.

### 2.3 Checks by hand

Start IMAGO on a test database with the Sandbox settings and `BC_WRITE_ENABLED=false`. In the Sandbox, a person in Accounting prepares the documents; IMAGO only reads them.

| # | In the Sandbox | Expected in IMAGO | OK |
|---|---|---|---|
| A | An order of $10,000 before tax, nothing invoiced | Linked to a production file: $10,000 in "Ordered, not invoiced" | [ ] |
| B | Invoice $4,000 of it | $4,000 "Invoiced" and $6,000 "Ordered", total still $10,000 | [ ] |
| C | Credit memo of $1,000 on that invoice | $3,000 "Invoiced" and $7,000 "Ordered" | [ ] |
| D | Invoice the rest; BC removes the order | Found again through its invoices, all of it "Invoiced" | [ ] |
| E | Cancel an invoice (corrective credit memo) | The invoice counts for zero, only once | [ ] |
| F | An order in USD | Converted at the rate of the sale, amount in USD kept | [ ] |
| G | The same order chosen on a second opportunity | Refused, with the number of the first one | [ ] |
| H | An order linked to nothing | On its own line, never added to the pipeline | [ ] |
| I | Turn the Sandbox connection off | The pipeline still opens, and says BC was not read | [ ] |
| J | Accounts of the BC customers created twice in a row | The second time creates none | [ ] |

IMAGO keeps BC orders in memory for up to 5 minutes: wait, or restart the test server, between two steps.

**Writing to BC ("Push to BC") is outside this procedure.** It is unchanged by the CRM. If it must be tested, do it on the Sandbox only, on a separate day, with the approval of the person in charge of BC.

---

## 3. Reviewing the quotes already sent

**Why.** Before Phase 0, a quote with several items or with shipping could show the customer an incomplete price. This finds them. It changes nothing: issued quotes keep their original values.

**Who.** One person in Sales and one in Estimating. Right needed: `sales.settings`.

1. **Choose where.** Preferably on a restored production backup (procedure 1), before deployment. Otherwise in production after deployment: the page runs in a database transaction that refuses any change.
2. Open **CRM › Vérification des prix** and export to Excel the same day. Results move when a material or a rate changes, so the first export is the reference: keep it.
3. Sort each quote:

   | Result | What to do |
   |---|---|
   | Price correct | Nothing |
   | Too low, accepted | Priority. Compare with the BC order and invoice: was the right price invoiced? |
   | Too low, waiting for an answer | Sales decides: honour the price, or send a new version |
   | Too low, refused or expired | Note it, nothing to correct |
   | Too high | Same path; it may explain a loss |
   | Estimate changed since | Compare with the quote's PDF or e-mail: the difference is only an indication |
   | Quantity missing, estimate not found | Check by hand from the quote |

4. For each quote to correct, write down: quote number, price sent, full price, difference, BC order and invoice, decision, by whom, date.
5. **Correct by sending a new version**, never by editing the issued quote. Imago refuses the edit, even to an administrator.
6. Accounting approves any correction of an invoice, and makes it in BC.
7. Management signs the total difference on accepted quotes.

**Finished when** every "too low" and "too high" quote has a written decision, and the export and decisions are filed together.

No customer is contacted by IMAGO during this review.

# Ridgeline Quote Approvals

A small service that prices draft quotes, checks stock, finds the right approver and records every decision.

## Repository

https://github.com/jumartinezfer/Ridgeline-technical-test

## How to Run

You need Node 22.13 or later and Python 3.9 or later. Run everything from the project folder. In Windows PowerShell, `npm` may be blocked. If so, use `npm.cmd` instead, for example `npm.cmd test`.

1. Install:

   ```
   npm install
   ```

2. Start the mock stock API in its own terminal (port 8080):

   ```
   python data-pack/mock_stock_api.py
   ```

3. Process the 10 sample drafts:

   ```
   npm run process
   ```

   - Prints a table and writes `outputs/routing_results.json`.
   - Saves the quotes in `data/demo.db`. Each run starts with an empty database, so earlier decisions and their audit log are removed.

4. Start the review service (port 3000):

   ```
   npm start
   ```

   - Every request needs an `X-User-Id` header with an ID from `approvers.csv`, for example `S01`.
   - Read: `GET /quotes` (filters: `status`, `approver_id`), `GET /quotes/:id`, `GET /quotes/:id/audit`.
   - Decide: `POST /quotes/:id/approve`, `/reject` and `/release`. Approve and reject accept a JSON body like `{"note": "..."}`.

5. Run the tests. They do not need the mock API:

   ```
   npm test
   ```

6. Simulate a stock API outage. It does not need the mock API and takes about 25 seconds:

   ```
   npm run process:outage
   ```

   - Uses a stock URL that refuses every connection.
   - Writes only to `var/`, never to `outputs/`.

## Approach

**Flow**

- Read a draft, check for a duplicate, price it, check stock, add flags, choose the approver, then save the quote with an audit entry.
- A quote specialist reviews first. If the rules ask for a manager or the VP, only that routed approver decides next.
- After approval, a quote specialist releases the quote.

**Pricing**

- Use the contract price if it is valid today. If not, use the list price.
- An expired contract price is flagged.
- The proposed discount is applied on top of that price.
- Effective discount = 1 - (net total / total at list price).
- Amounts are calculated with whole numbers, not floats, so exactly 15% stays exactly 15%.
- The service never guesses a price. An unknown part or customer gives an empty total, and that quote cannot be approved.

**Stock checks**

- One batch request per quote, up to 50 parts per request.
- Flags: out of stock in all warehouses, not found, or a reading older than 24 hours.

**Routing**

- Tiers are checked from strictest to loosest, using the effective discount and the net total.
- If the approver is out of office today (Chicago time), the service follows the backup chain and stops if it loops.
- If nobody is available, the quote is flagged and cannot be approved.

**Where the rules live**

- `config/approval_rules.json` holds the tiers, thresholds, age limits, duplicate window and timezone.
- The file is checked when it loads. A broken file stops the run.
- Approvers, backups and out-of-office dates come from `approvers.csv`.

**Key decision: route on the effective discount, not the proposed one**

- The proposed discount does not include the discount already inside a contract price.

| Draft | Proposed | Effective | Approver by proposed discount | Actual approver |
|---|---|---|---|---|
| DQ-24103 | 22% | 26.22% | Regional manager | VP of Sales |
| DQ-24107 | 12% | 15.38% | Specialist only | Regional manager |

**Stubs**

| Stub | Today | Production version |
|---|---|---|
| Login | The `X-User-Id` header is trusted | Single sign-on, with roles from the company directory |
| Editing a quote | `PATCH /quotes/:id` returns 501 | An edit that starts the review again (see below) |
| Sending to the customer | `release` only changes the status | Send the quote and store the delivery result |
| Draft intake | Read from `draft_quotes.json` | Read from the extraction team's queue |

**How an edit would work (not built)**

- Save the change with the values before and after in the audit log.
- Cancel earlier approvals and send the quote back to the specialist. Old approvals stay in the audit log.
- Calculate the price again, check stock again and choose the approver again.
- Give the quote a new version number, so nobody can approve an old version by mistake.

**Open questions**

- The VP of Sales has no backup. If the VP is out, who approves? Today the quote is flagged and waits, and it can only be rejected.
- Who approves last? The policy says a specialist gives final approval, but also that managers approve after specialist review. Today the specialist reviews first, the manager decides, and a specialist releases.

## Reliability

- **Retries:** each stock request has a 2-second timeout and up to 4 attempts. The wait grows each time, has a random part, and respects `retry_after_seconds`. Only 5xx, 429, timeouts and network errors are retried. Every retry is logged to the console.
- **Stock unavailable:** the quote is flagged "stock unavailable after retries" and still gets priced and routed. A flagged quote needs a note to be approved.
- **Stale data:** stock readings older than 24 hours and reporting exports older than 36 hours are flagged.
- **Sample export:** it is 31.5 hours old at the sample time, so it is within the limit and is not flagged. But exports run every night at 02:00, and the October 12 export is missing. Production should alert on a missing export, not only on its age.
- **Duplicates:** the same `rfq_id` with the same parts, quantities and units within 24 hours is marked as a duplicate. It has no approver and cannot be approved.
- **Double approvals:** the update only works if the status has not changed since it was read. A second approval of an approved quote gets a 409.
- **Lost quotes:** a quote and its first audit entry are saved together, or not at all. A saved quote is not overwritten during a run. An invalid draft stops the run with an error, so it is not skipped silently. Production would confirm a queue message only after saving, and move bad drafts to a separate queue.
- **Audit log:** each status change and its audit entry are saved together, with the real time. Database triggers block changes and deletes.
- **Roles:** specialists review and release, and only the routed approver decides after that. Others get a 403, and unknown users get a 401. The header can be faked, so production needs single sign-on with roles from the company directory.

## Production

This is a proposed design. It is not built.

```mermaid
flowchart LR
  subgraph onprem["Ridgeline on-premises"]
    SAP["SAP"]
    RDB[("Reporting DB")]
    STOCK["Stock API"]
    SAP -->|"nightly export"| RDB
  end
  subgraph cloud["Quote approval service"]
    WORKER["Worker: price, check, route"]
    PG[("PostgreSQL: quotes and audit log")]
    API["Review API"]
    NOTIFY["Notifications"]
  end
  QUEUE["Extraction team queue"] -->|"drafts"| WORKER
  RDB -->|"read-only"| WORKER
  STOCK -->|"read-only"| WORKER
  WORKER --> PG
  PG <--> API
  PG -->|"new work"| NOTIFY
  USERS["Specialists and approvers"] --> API
  SSO["Single sign-on"] -->|"identity and roles"| API
  NOTIFY --> USERS
  NOSAP["No write path to SAP"] ~~~ SAP
```

**Deployment and connections**

- Run the worker and the review API as two containers, so each can be restarted alone.
- Reach the reporting database and stock API over a private connection, with read-only accounts.
- Give the service no SAP credentials.
- Keep passwords and keys in a secret manager.

**Monitoring**

- Time from draft to approval, by tier and by approver.
- Quotes waiting too long, and quotes with no available approver.
- Stock API errors, retries and outages.
- Age of the last export, and an alert when a nightly export is missing.
- Queue length and drafts that failed.

**Changing rules without a code release**

- Today the rules are in a JSON file, so a change needs no code change. The next run uses it.
- In production, keep versioned rules in PostgreSQL, checked before they become active.
- Ask a second person to approve each rule change, and save the rule version with each quote.

**With two more weeks**

- Week 1: single sign-on, PostgreSQL, queue intake and quote editing.
- Week 2: notifications, sending to the customer, monitoring, and a pilot with a few specialists.
- Agree the open questions with Ridgeline before the pilot.

# Read-only reporting (migration 0063)

Migration `0063_reporting_readonly.sql` adds a `reporting` schema with three aggregate views and a
login role, `reporting_ro`, that can read only those views. The role has **no password** until you
set one. Nothing below contains a password; generate it in a password manager.

## Views (counts only, grouped by America/New_York day)

| View | Columns |
| --- | --- |
| `reporting.signups_daily` | `day, role_today, is_test, signups` |
| `reporting.estimates_sent_daily` | `day, is_test, proposals_sent, emails_sent, emails_delivered, emails_opened, emails_bounced` |
| `reporting.estimate_requests_daily` | `day, is_test, invites_public_form, invites_shop_named, shop_leads_web, shop_leads_voice` |

Test data (names like 'Coder QA%', emails planittour+qa% / homeowner.test+ps@example.com,
'123 Test Street', 'TEST -' notes) is flagged `is_test = true`, not deleted. Use `where not is_test`
for real numbers. There is no `email_events_daily`: no table stores Resend webhook events.

## After the migration is merged and deployed

1. **Set the password.** Supabase dashboard > SQL editor, project `fqxdsgcocthxiaaxvuek`:

   ```sql
   alter role reporting_ro with password '<generated>';
   ```

   Generate the value in your password manager first (32+ characters, no quotes). Do not paste it
   into chat, email or a ticket.

2. **Build the connection string.** Dashboard > Connect > Connection string, pick the Supavisor
   pooler (session mode is fine for reports; transaction mode for serverless). Copy the host and
   port from there, then use:

   ```
   postgresql://reporting_ro.fqxdsgcocthxiaaxvuek:<password>@<pooler-host>:<port>/postgres?sslmode=require
   ```

   The user must be `reporting_ro.<project-ref>`; the pooler routes by the suffix. URL-encode the
   password if it has special characters.

3. **Save it** as the secret `REPORTING_DATABASE_URL` (password manager and wherever the
   reporting job runs). Do not commit it.

4. **Test it:**

   ```sql
   select * from reporting.signups_daily order by day desc limit 10;
   select * from reporting.estimates_sent_daily where not is_test order by day desc limit 10;
   select * from public."user" limit 1;   -- must fail: permission denied
   ```

## Confirm the Data API does not expose the schema

Dashboard > Project Settings > API (Data API settings) > Exposed schemas: it should list only
`public` and `graphql_public`. Do not add `reporting`. The migration also revokes the schema from
`anon` and `authenticated`, so even if it were added the API roles could not read it.

## What the role can and cannot do

- Can: connect, read the three views, read Postgres catalog metadata (table and column names).
- Cannot: read any `public` table (no grants, RLS is on), write anything, create objects, bypass
  RLS. Sessions are read-only, 15 s statement timeout, 30 s idle-in-transaction timeout, at most 3
  connections.
- Supabase grants PUBLIC `usage` on the `public` schema, so the role can see table names there. It
  still gets permission denied on the data.
- To rotate or turn it off: `alter role reporting_ro with password '<new>';` or
  `alter role reporting_ro nologin;`.

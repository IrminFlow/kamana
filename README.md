# Kamana

[Kamana](https://kamana.in) is a bilingual employment directory. Applicants verify an Indian mobile number and agree to publish their contact details. Employers search by state, optional city or PIN, and trade or job. The [architecture notes](docs/PLAN.md) describe the data model and limits.

| Directory | Purpose |
| --- | --- |
| `web/` | Vite pages, TypeScript forms, styles and lookup data |
| `api/`, `lib/server.ts` | Vercel HTTP routes for public writes |
| `convex/` | Data, search, verification, admin, scheduled reports and email |
| `tests/` | Isolated Convex and DOM tests |
| `reference/` | Historic design references excluded from Vercel |

## Local development

Use Node 26, run `npm ci`, then start `npm run dev:convex` and `npm run dev` in separate terminals.
Set `VITE_CONVEX_URL` and `CONVEX_URL` to the same development deployment in `.env.local`. Set a development-only `SERVER_SECRET` of at least 32 characters locally and in that Convex deployment.

Only on an isolated development deployment, setting `OTP_DEV_MODE=true` enables the local test code `000000`. Production must use Firebase. Firebase phone sign-in requires an authorized domain, Phone enabled, an SMS policy allowing India, and active Google Cloud billing. The Vercel OTP route only validates the request. The browser then calls Firebase to send the SMS.

## Operations

Use [the admin dashboard](https://kamana.in/admin) with a verified Google account listed in the production Convex setting `ADMIN_EMAILS`. The dashboard supports profile creation, editing, visibility and deletion. Complaints have a status, a public tracking note and a separate option to email updates. Check open complaints daily, including when notifications are unavailable. The site promises acknowledgement within 48 hours and aims to resolve complaints within one month.

Convex schedules a report for 00:10 India time covering the previous calendar day, including days with no new profiles. It uses `REPORT_INBOX` or the team mailbox by default. Treat the report as personal data.

## Build and release

1. Run `npm run typecheck`, `npm test` and `npm run build`. The automated tests use synthetic data and mock external delivery.
2. Verify the linked Vercel team and project before a production deployment. Vercel runs the Convex deployment and Vite build together via `vercel.json`. A Git push alone does not guarantee a release.
3. Run `npm run check:live` after release. It checks the production pages, assets, validation and read queries with no SMS, email or record creation. Separately verify real SMS, admin sign-in and email receipt with authorized accounts.

Vercel needs `CONVEX_DEPLOY_KEY`, `CONVEX_URL`, `SERVER_SECRET` and the public web configuration `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID` and `VITE_FIREBASE_APP_ID`. The build injects `VITE_CONVEX_URL`.

Convex needs the matching `SERVER_SECRET`, `FIREBASE_PROJECT_ID`, `ADMIN_EMAILS`, `RESEND_API_KEY`, `MAIL_FROM` and `GRIEVANCE_INBOX`. Optional settings are `SITE_URL` and `REPORT_INBOX`. Keep `OTP_DEV_MODE` and `RESEND_TEST_MODE` off in production.

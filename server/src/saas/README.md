# Hosted (SaaS) mode

Everything that turns Checkmate into a multi-customer service lives in this folder. It is off unless `SAAS_ENABLED=true`. With it off, every hook below is a no-op or a pass-through, and Checkmate runs as upstream.

## Upstream hooks

These are the only upstream files this mode touches; the client's own code lives in `client/src/saas`. Keep it that way: add new behaviour here, not in upstream files.

| File                                                                  | Hook                                                                                                                                         |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/src/index.ts`                                                 | `import "@/saas/register.js"` before any model, so the model plugins reach every model; `saas.runStartup(startApp)` runs startup as system   |
| `server/src/config/routes.ts`                                         | `saas.mount(app, apiServices, authMiddlewareLookup)` before upstream's routers                                                               |
| `server/src/utils/logger/logger.ts`                                   | `redactRequestPath` also masks `code` and `state` in a query, so sign-in callback codes never reach the request log                          |
| `server/src/worker/worker.helper.ts`                                  | the orphan cleanup stops when it reads no teams or no monitors, so a bad read can never delete every customer's monitors                     |
| `server/src/config/services.worker.ts`                                | `saas.scopeJobHandlers({...})` around the job handler map; `saas.guardProbes(...)` around the provider registry                              |
| `server/src/config/services.shared.ts`                                | `saas.brandTemplates(compile)`: emails say Beacon, not Checkmate; `saas.guardNotifiers({...})` around the alert providers                    |
| `server/src/app.ts`                                                   | `saas.brandShell` before `express.static` (Beacon in the HTML shell and link previews); a raw-body JSON parser for connect's webhook         |
| `server/src/app.ts`                                                   | a JSON 404 for unmatched `/api` paths: never the app shell, never a file error naming server paths                                           |
| `server/src/domain/incidents/incident.service.ts`                     | an incident whose resolver another team holds (an agency) or was deleted still opens, with `resolvedByEmail`                                 |
| `server/src/domain/monitors/monitor.service.ts`                       | `createMonitor` awaits `addJob`: a failed job write fails the request instead of an unhandled rejection that stops the API                   |
| `server/package.json`, `server/package-lock.json`                     | the `openid-client` dependency                                                                                                               |
| `client/src/Pages/CreateMonitor/index.tsx`                            | `useHiddenMonitorTypes()` shows paid types the team has not switched on as locked, "Not on this plan."                                       |
| `client/src/Components/sidebar/index.tsx`                             | `useHiddenSections()` hides paid sections and, for customers, the installation's logs; Back to Clients replaces the star prompt              |
| `client/src/Pages/Dashboard/index.tsx`                                | `useHiddenSections()` hides the installation's queue and diagnostics cards from customers                                                    |
| `client/src/App.tsx`                                                  | `useSaasTheme()` gives every screen style C in hosted mode; `<SaasRoutes>` adds `/beacon` around upstream's routes and sends customers there |
| `client/src/Components/inputs/forms/FormRadioGroupField.tsx`          | a `disabled` option, for locked paid types                                                                                                   |
| `client/src/Components/inputs/TextInput.tsx`                          | a field's visible label is tied to its input, so screen readers name the field                                                               |
| `client/src/Components/actions-menu/index.tsx`                        | the row actions button has a name (the existing Actions column label), so a screen reader announces it                                       |
| `client/src/Components/inputs/Checkbox.tsx`                           | a passed `aria-label` reaches the checkbox input instead of being dropped                                                                    |
| `client/src/Components/design-elements/OfflineBanner.tsx`             | the banner text keeps its white on red, where Beacon's grey note colour made it unreadable                                                   |
| `client/src/Components/layout/RootLayout.tsx`                         | `MonitoringPhone` gives phones Beacon's tab bar and agency bar in hosted mode                                                                |
| `client/src/Components/sidebar/Logo.tsx`                              | Beacon's mark and name in place of Checkmate's                                                                                               |
| `client/src/Components/design-elements/HeaderActions.tsx`             | hides Checkmate's update badge from customers                                                                                                |
| `client/src/Hooks/useWhatsNew.ts`                                     | skips Checkmate's What's new popup                                                                                                           |
| `client/src/Pages/NotFound/index.tsx`                                 | a plain title, without Checkmate's drawing                                                                                                   |
| `client/src/Pages/Settings/index.tsx`                                 | hides the installation's tabs, the URL switch and Save from customers, and Checkmate's About box                                             |
| `client/src/Pages/StatusPage/Status/themes/shared/BaseStatusPage.tsx` | hides the "Powered by Checkmate" footer                                                                                                      |
| `client/src/Pages/StatusPage/Create/index.tsx`                        | hides the custom domain box, which the server refuses until a domain's ownership is checked                                                  |
| `client/src/Components/design-elements/Table.tsx`                     | a phone card's value wraps or ellipsizes inside the card, so a long email or URL never widens the page                                       |
| `server/src/api/middleware/handleErrors.ts`                           | an unexpected error answers "Server error"; its own text (a database message) stays in the log                                               |
| `client/src/Hooks/UseApi.ts`                                          | `useDelete` shows the server's `msg`, as the other hooks do, not "Request failed with status code …"                                         |
| `server/test/unit/saas/oidcService.test.ts`                           | new, not a change: Jest only reads `server/test`; sign-in refuses an email the provider has not verified                                     |
| `server/test/unit/saas/siteOwnership.test.ts`                         | new, not a change: Jest only reads `server/test`; a website is served only to the team that owns it                                          |
| `server/test/unit/saas/requestScope.test.ts`                          | new, not a change: Jest only reads `server/test`; installation-wide routes refuse a team's admin, in any letter case                         |
| `server/test/unit/saas/siteParts.test.ts`                             | new, not a change: Jest only reads `server/test`; a website's own monitor can't be deleted on its own, a removal can                         |

## What it does

- **Tenant guard** (`tenantScope.plugin.ts`, `tenantContext.ts`): a global Mongoose plugin scopes every query, aggregate and insert on any model that holds a team (`teamId`, `metadata.teamId`, or Team itself) to the current team. Startup refuses to run if a team model is unguarded. A request runs as system until it authenticates, then as the caller's team (`requestScope.ts`). A job runs as its monitor's team (`jobs.ts`). One exception: the signed-in user reads and edits their own record by id from any team they work in, so an agency's user can work in a client's team; deleting it stays scoped.
- **Reference guard** (`referenceGuard.plugin.ts`): while a team works, every id it saves that points at another document must name one of its own. Another team's id and an id that exists nowhere get the same 400 `Unknown <Model> id`, so a refusal never reveals that another team's document exists.
- **Status pages** (`requestScope.ts`): a page runs as its own team, so it can only show that team's monitors. An unknown page, a page of another team and a failed sign-in all answer the same 404.
- **Sign in with an OpenID Connect provider** (`oidc/`): one customer at the provider is one team. Links live in `saas_customers` and `saas_identities`, not on upstream's Team and User. A linked user cannot use a password or password recovery (`signInGuard.ts`).
- **Operator-only routes**: connect, diagnostics, queue, logs, and settings changes are for the superadmin only, never a customer's admin.
- **Paid monitor types** (`customers/`): `hardware`, `docker` and `heartbeat` are refused at the model for a customer's team until switched on. A team with no customer (the operator's own) is unrestricted.
- **Per-team rate limit**: all of a team's users and API keys together.
- **Beacon dashboard** (`beacon/`, `client/src/saas/beacon`): a customer's websites (Beacon), adding one (connect), agencies and their clients (Zitadel). Which websites a team owns lives in `saas_sites`; every call that reaches Beacon goes through it.
- **A website's own monitors** (`beacon/siteParts.plugin.ts`): its uptime and PageSpeed monitors and its down alert can't be deleted on their own (API, API keys or MCP), or the site would look live with nothing watching it; nor can a team change what the monitor checks (url, type), take the alert off it, or rename the alert. Removing the website deletes them.
- **Change history** (`audit/`): the website actions a team makes in Beacon (clear cache, refresh pages, settings, removal), recorded on `/api/v1/saas/sites` and kept 365 days in `saas_audit_logs`. Nothing else is recorded.

## Settings

| Variable                         | Required           | Description                                                                                                                                                          |
| -------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SAAS_ENABLED`                   | No                 | `true` turns hosted mode on (default `false`)                                                                                                                        |
| `TEAM_API_LIMIT_PER_MINUTE`      | No                 | Requests a minute for all of one team's users and API keys together (default `1200`). Counted per API process                                                        |
| `TEAM_INVITES_PER_HOUR`          | No                 | Clients and members one team may invite an hour (default `20`): each answer tells whether an email has an account. Counted per API process                           |
| `SAAS_OPERATOR_TOKEN`            | No                 | Bearer token for the operator API, at least 32 characters. The API is off without it                                                                                 |
| `SAAS_SIGNUP_TOKEN`              | No                 | Bearer token the Beacon login sends with Create account and Google sign-up (`POST /api/v1/saas/signup`), at least 32 characters. Sign-up is off without it           |
| `OIDC_ISSUER`                    | No                 | The provider's issuer URL. Turns on sign-in with the provider                                                                                                        |
| `OIDC_CLIENT_ID`                 | With `OIDC_ISSUER` | Client ID registered at the provider                                                                                                                                 |
| `OIDC_CLIENT_SECRET`             | No                 | Client secret, for a confidential client                                                                                                                             |
| `OIDC_REDIRECT_URI`              | With `OIDC_ISSUER` | `https://<server>/api/v1/auth/oidc/callback`, as registered at the provider                                                                                          |
| `OIDC_TENANT_CLAIM`              | With `OIDC_ISSUER` | ID token claim naming the customer. Zitadel: `urn:zitadel:iam:user:resourceowner:id`                                                                                 |
| `OIDC_ROLE_CLAIM`                | No                 | ID token claim holding roles. Zitadel: `urn:zitadel:iam:org:project:roles`. Absent: everyone is a user                                                               |
| `OIDC_ADMIN_ROLE`                | No                 | Role that makes someone an admin of their team (default `admin`). Nobody becomes superadmin this way                                                                 |
| `OIDC_OPERATOR_SUBJECTS`         | No                 | Provider user ids (`sub`), comma separated, that sign in as the operator (the superadmin account). Only this list grants it, never the provider                      |
| `OIDC_REFUSED_TENANTS`           | No                 | Tenant claim values, comma separated, that are never a customer: their sign-in is refused (`noCustomer`). Zitadel: list the default (admin) organization's id        |
| `OIDC_POST_LOGOUT_REDIRECT_URI`  | No                 | Where the provider sends the browser after logout, such as its own "signed out" page. Must be registered on the provider app. Default `<CLIENT_HOST>/login`          |
| `OIDC_SCOPES`                    | No                 | Default `openid email profile`. Zitadel adds the organization claim only for `urn:zitadel:iam:user:resourceowner`, and roles for `urn:zitadel:iam:org:project:roles` |
| `PROVIDER_PRIVATE_URL`           | No                 | The provider's private address (e.g. `http://127.0.0.1:8096`) when it is not on the internet. Discovery, token, keys, user info and Zitadel API calls go there, with `X-Forwarded-Host`/`-Proto` naming the public origin |
| `ZITADEL_ORG_NAME_CACHE_SECONDS` | No                 | How long an organization's name from Zitadel is reused (default `300`); a rename shows within it                                                                     |

Set `TOKEN_TTL=1h` in hosted mode, so access ends within an hour of someone being removed at the provider.

## API

- `GET /api/v1/auth/oidc/start` sends the browser to the provider. `GET /api/v1/auth/oidc/callback` redirects to `<CLIENT_HOST>/login#token=<jwt>&idToken=<provider id token>`, where the login page finishes sign-in, or on failure to `<CLIENT_HOST>/login?signInError=<error name>` (its key in `oidc.errors.ts`, or `other`). With sign-in on, `/login` has no form of its own: it sends the browser straight to the provider, which signs a live provider session in without a screen. After a logout, `/login` first goes to the provider's end-session URL (`GET /api/v1/auth/oidc` returns it as `logoutUrl`) with the id token, so the provider session ends too and the logout sticks; the provider app must list `<CLIENT_HOST>/login`, or `OIDC_POST_LOGOUT_REDIRECT_URI` when set (for example the provider's own "signed out" page), as a post-logout redirect. With sign-in on, Checkmate's own `/login`, `/register`, `/forgot-password` and `/set-new-password` never render: `<SaasRoutes>` shows `ProviderSignIn` in their place, which goes to the provider, or shows only why the last sign-in failed, with a way to sign in again or to sign out of the provider and use another account. Until the server says whether sign-in is on, nothing renders and the check retries, so a restarting server never shows a form. The server refuses every password sign-in and recovery, and registering once a superadmin exists (the first account, the operator's, may still register). The operator signs in through the provider too: list their provider user id in `OIDC_OPERATOR_SUBJECTS`, and that account signs in as the superadmin.
- `GET /api/v1/saas/features` (signed in): `{ paidMonitorTypes, enabledFeatures }`; `enabledFeatures` is `null` when nothing is restricted.
- `GET /api/v1/saas/audit-logs?page=0&rowsPerPage=25&path=/api/v1/saas/sites/example.com` (admin): the caller's team; the superadmin sees every team. `path` keeps only changes at that path or under it (a website's Change history).
- Operator API, `Authorization: Bearer $SAAS_OPERATOR_TOKEN`, keyed by the provider's customer id:
  - `GET /api/v1/saas/operator/customers/:externalId`
  - `PUT /api/v1/saas/operator/customers/:externalId/features` with `{ "enabledFeatures": ["docker"] }`

A customer not seen yet is created, so billing can switch features on before the customer's first sign-in.

## Known limits

- The per-team limit uses the in-memory store: it counts per API process.
- A website's Google page (search totals, top searches, sitemaps) and its Search Console property are kept for 10 minutes per API process.
- A website's crawler report is kept for 10 minutes per API process, per team and range; its pages and the agency's client list share it.
- Checkmate Connect backups do not include the `saas_*` collections. Back hosted mode up at the database.
- A crash mid sign-up can leave a Zitadel org without a Beacon account; remove it in the console.
- Slack, Teams, Matrix, Pushover, Signalgrid, Mattermost, ntfy, Rocket.Chat and PagerDuty messages still name Checkmate: each provider builds its own text, with no shared hook short of editing 8 upstream files.
- The branded HTML shell (`brandShell.ts`) is read once per API process: after each client build, restart the API, or pages load a script that no longer exists and stay blank.
- Removing a website keeps its `saas_sites` row as `removed`: the hostname stays reserved to that team, so only its own connect can add it again. If the domain changes hands, the operator clears it by linking the website to the new customer (`POST /sites`), which takes the removed row over.

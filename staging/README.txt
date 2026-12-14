APPS BY BILL — ISOLATED PERSISTENT STAGING
Prepared December 7, 2026. NOT DEPLOYED.

Purpose
Run the app-sales Admin/API separately from LyriBop song services. Uses a dedicated PostgreSQL database and stable host-secret configuration. Only app_sales_ tables are installed. No song server, email transport, ad scheduler, order routes or live PayPal client is imported. Live purchasing is always disabled in this staging service.

Hosting preparation
Use a new staging web service and a NEW PostgreSQL database. Do not change the existing LyriBop service, database or song payment credentials. Resource creation, plan costs and host-domain assignments need review before provisioning. A separate service still needs explicit database-resource verification: the code cannot tell whether someone pasted a live database URL into APPS_DATABASE_URL.

Repository root: work/lyribop-apps-release checkout (deploy its reviewed app-sales branch).
Build command: npm ci --prefix staging --ignore-scripts
Start command: node staging/server.mjs
Health path: /health
Required Node runtime: 24 or later.
The staging/package-lock.json pins dependencies. No root song dependencies or start script are needed.

Private host environment
Use staging/.env.example as a NAME-ONLY template. Enter actual values directly in the hosting service's private secret settings; never commit .env files, private issuer keys, API secrets or passwords.
- APP_SALES_STAGING_ONLY=true
- APPS_STAGING_ORIGIN: dedicated HTTPS staging service origin. Never a live LyriBop hostname.
- APPS_DATABASE_URL: separate staging PostgreSQL connection URL. Do NOT set DATABASE_URL.
- APPS_ADMIN_USER and a unique APPS_ADMIN_PASSWORD of at least 24 characters.
- APPS_PAYPAL_ENVIRONMENT=sandbox. Live mode is rejected.
- Dedicated app-sales sandbox client ID, client secret and staging webhook ID.
- Stable staging Ed25519 private issuer key + key ID, kept in host secret storage. Do not regenerate them during a restart or deploy. Never reuse a future production issuer key. No actual issuer key is included here.
- APPS_TRUST_PROXY_HOPS=0 by default. Set 1 only behind the managed HTTPS reverse proxy, where the Node port is not independently reachable by untrusted clients. This trusts the nearest proxy's HTTPS indication; it does not add TLS itself.

Provisioning order
1. Review deployment source, hosting charges and dedicated database identity.
2. Create the separate service/database and configure HTTPS/admin/database settings privately.
3. Start with payment/issuer secrets unset: Admin readiness indicates missing setup; checkout cannot proceed.
4. Provision a stable STAGING issuer and dedicated sandbox payment configuration. Register this service's exact /api/apps/paypal/webhook URL. Do not alter the song webhook or reuse a previous temporary tunnel callback accidentally.
5. Link remotely validated monthly/yearly sandbox plans using Admin. Do not recreate plans automatically on deploy. No product/plan/webhook is created by this server's startup.
6. Build an isolated Mac test client pinned to the new staging origin/public issuer key. Current sandbox Mac transport supports the temporary tunnel only; extend the explicit trusted build configuration before using a permanent staging host. Do not repoint the installed office app.
7. Verify first payment, stable signed license and restart persistence, renewal/failure/cancellation, recovery and download delivery. The old memory-only local test state is not migrated automatically; preserve its verification notes and do not blindly recreate subscriptions.

Artifacts
The Admin approval control verifies only fixed https://lyribop.com/downloads ZIP locations and SHA256. A staging hostname cannot silently substitute for the approved installer host. A finalized hosted test ZIP and reviewed delivery policy are still needed. Downloads require an issued license and recorded verified payment; expiry/cancellation preserves reinstall lookup and never grants new paid access. First-time bootstrap download/release policy is still pending.

Operational checks
- Admin page and JS require Basic authentication over HTTPS.
- Admin writes also require the exact trusted staging Origin.
- Health contains no secrets. Other HTTP access is rejected unless routed through the reviewed HTTPS proxy. No-index response headers discourage search indexing; authentication is what protects Admin.
- Database migrations finish before the web listener starts. Startup DB failures do not fall back to memory.
- Process shutdown closes the listener and database pool. Deployment does not create signing keys or payment resources.
- Keep managed database backups and protect/restore the exact issuer key separately. A database backup alone cannot recreate a lost private signing key.
- Keep this service sandbox-only until live launch has its own approved configuration and tests.

Verification completed locally
File-backed isolated PGlite database closed/reopened with a new HTTP server: fictional company pairing + secret-authenticated polling and draft release survived restart. Test used dummy PayPal credentials and an ephemeral in-memory test issuer; no external payment API was contacted. Separate tests reject live settings, legacy song DB fallback, weak auth, malformed issuer and forged forwarded-protocol headers. This is not a real hosted PostgreSQL failover/backup restore test.

Render deployment draft (not submitted)
Use staging/render.staging.yaml for a NEW Blueprint only. Do not use or replace the root render.yaml, which belongs to the existing song service. The draft proposes one Starter web service and one small paid PostgreSQL instance with 1 GB storage, public database connections blocked, and automatic deploys off. Actual current recurring charges must be reviewed in Render before creating resources. No cost approval is implied by this file. Verify that the two resource names do not already exist before submission, because Blueprint name matches can update existing resources.
The database connection is supplied by the explicit fromDatabase reference. No live DATABASE_URL, existing environment group, custom live domain, payment secret or issuer key is included. Supply the actual newly assigned staging HTTPS origin and admin username during setup; the host creates an admin password. Keep that password private and obtain it through the host's settings. Signing and sandbox payment readiness remain incomplete until configured separately.
Reference checked December 7, 2026: https://render.com/docs/blueprint-spec
Account inspection is pending Render sign-in in Chrome. No cloud resources have been created, no branch pushed, and no deployment initiated.

Deployment update December 7: initial deployment now live at https://apps-by-bill-staging-20261207.onrender.com . Health/database and access protection verified; authenticated Admin and payment/issuer configuration still pending. Earlier NOT DEPLOYED statements above describe the preparation checkpoint. Resource IDs and checks are saved in hosted-staging-verification.json.

Stable issuer alternative, December 8
APPS_LICENSE_SEED accepts a host-generated cryptographically random secret of 32–256 ASCII characters (letters, digits, + / _ = -). Render UI and Blueprint generators can use different encodings. Use Render's Generate value once in private environment settings; never regenerate it on restart or deploy. Configure a unique staging APPS_LICENSE_KEY_ID and leave APPS_LICENSE_PRIVATE_KEY unset. The service hashes a versioned staging-only domain prefix and the exact saved secret with SHA-256, then uses those 32 bytes as the Ed25519 seed to derive the same private key in memory; it does not generate a new identity on startup. The seed is equivalent to the private key and requires the same private backup and access restrictions. Do not commit, log or archive an actual seed. /api/admin/apps/issuer requires Admin authentication and returns only environment, key ID and PUBLIC key for the isolated Mac test build. Existing PEM-key configuration remains supported; seed plus PEM is rejected.

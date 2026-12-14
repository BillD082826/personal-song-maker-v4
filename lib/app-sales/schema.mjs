export const APP_SALES_SCHEMA=`
CREATE TABLE IF NOT EXISTS app_sales_environment(singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK(singleton=true),environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS app_sales_plans(id TEXT PRIMARY KEY,product_id TEXT NOT NULL,provider_plan_id TEXT UNIQUE,environment TEXT NOT NULL DEFAULT 'sandbox' CHECK(environment IN ('sandbox','live')),updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS app_sales_pairings(id UUID PRIMARY KEY,company_id TEXT NOT NULL,product_id TEXT NOT NULL,secret_hash TEXT NOT NULL,expires_at TIMESTAMPTZ NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS app_sales_subscriptions(id UUID PRIMARY KEY,pairing_id UUID NOT NULL UNIQUE REFERENCES app_sales_pairings(id),plan_id TEXT NOT NULL REFERENCES app_sales_plans(id),provider_id TEXT UNIQUE,status TEXT NOT NULL DEFAULT 'pending',payer_email TEXT,paid_until TIMESTAMPTZ,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS app_sales_payments(id TEXT PRIMARY KEY,subscription_id UUID NOT NULL REFERENCES app_sales_subscriptions(id),amount_cents INTEGER NOT NULL,currency TEXT NOT NULL,status TEXT NOT NULL,paid_at TIMESTAMPTZ NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS app_sales_events(id TEXT PRIMARY KEY,event_type TEXT NOT NULL,state TEXT NOT NULL CHECK(state IN ('processed','needs_review','ignored')),note TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS app_sales_licenses(subscription_id UUID PRIMARY KEY REFERENCES app_sales_subscriptions(id),company_id TEXT NOT NULL,token TEXT NOT NULL,expires_at TIMESTAMPTZ NOT NULL,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS app_sales_releases(id UUID PRIMARY KEY,product_id TEXT NOT NULL,version TEXT NOT NULL,build INTEGER NOT NULL,download_url TEXT NOT NULL,sha256 TEXT NOT NULL,published BOOLEAN NOT NULL DEFAULT false,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE(product_id,build));
ALTER TABLE app_sales_releases ADD COLUMN IF NOT EXISTS bootstrap_approved BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE app_sales_releases ADD COLUMN IF NOT EXISTS activation_verified BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE app_sales_releases ADD COLUMN IF NOT EXISTS issuer_key_id TEXT;
ALTER TABLE app_sales_releases ADD COLUMN IF NOT EXISTS issuer_public_sha256 TEXT;
CREATE TABLE IF NOT EXISTS app_sales_audit(id BIGSERIAL PRIMARY KEY,event TEXT NOT NULL,at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS app_sales_complimentary(id UUID PRIMARY KEY,company_id TEXT NOT NULL UNIQUE,recipient TEXT NOT NULL,reason TEXT NOT NULL,token TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
INSERT INTO app_sales_plans(id,product_id) VALUES('pmm-monthly','pmm'),('pmm-yearly','pmm') ON CONFLICT DO NOTHING;
`;

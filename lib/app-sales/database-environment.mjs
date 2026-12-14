// A database belongs to one payment environment for its lifetime.
// Older databases had no marker; conservatively treat their records as sandbox.
export async function assertAppDatabaseOwnership(pool) {
 const result=await pool.query("SELECT to_regclass('public.orders') IS NOT NULL OR to_regclass('public.store_settings') IS NOT NULL AS song_database");
 if(result.rows[0].song_database)throw Error('This database contains song-service tables. Use a separate app-sales database.');
}
export async function bindDatabaseEnvironment(pool, environment) {
 if (!['sandbox', 'live'].includes(environment)) throw Error('Unknown app-sales database environment.');
 const client = await pool.connect();
 try {
  await client.query('BEGIN');
  await client.query('LOCK TABLE app_sales_environment IN EXCLUSIVE MODE');
  const current = (await client.query('SELECT environment FROM app_sales_environment WHERE singleton=true')).rows[0];
  if (current) {
   if (current.environment !== environment) throw Error('App-sales database environment mismatch. Use a separate database; existing records were not changed.');
  } else {
   const legacy = (await client.query(`SELECT EXISTS(
    SELECT 1 FROM app_sales_pairings UNION ALL SELECT 1 FROM app_sales_subscriptions
    UNION ALL SELECT 1 FROM app_sales_payments UNION ALL SELECT 1 FROM app_sales_events
    UNION ALL SELECT 1 FROM app_sales_licenses UNION ALL SELECT 1 FROM app_sales_releases
    UNION ALL SELECT 1 FROM app_sales_audit
    UNION ALL SELECT 1 FROM app_sales_complimentary
    UNION ALL SELECT 1 FROM app_sales_plans WHERE provider_plan_id IS NOT NULL OR environment <> 'sandbox'
   ) AS present`)).rows[0].present;
   if (legacy && environment !== 'sandbox') throw Error('Unmarked app-sales records must remain sandbox. Use an empty separate production database.');
   await client.query('INSERT INTO app_sales_environment(singleton,environment) VALUES(true,$1)', [environment]);
  }
  const mismatch = (await client.query('SELECT id FROM app_sales_plans WHERE provider_plan_id IS NOT NULL AND environment <> $1 LIMIT 1', [environment])).rows.length;
  if (mismatch) throw Error('PayPal plan environment conflicts with this app-sales database.');
  await client.query('COMMIT');
 } catch (error) {
  await client.query('ROLLBACK');
  throw error;
 } finally { client.release(); }
}

// Additive migration only. Does not enable workers or send posts.
import pg from 'pg';
import {validateDeliveryInstallation} from '../lib/ad-delivery-records.mjs';
validateDeliveryInstallation(process.env);
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});
const db=await pool.connect();
try{
 await db.query('BEGIN');
 for(const platform of ['facebook','instagram','pinterest'])await db.query(`ALTER TABLE ad_scheduler_${platform}_worker ADD COLUMN IF NOT EXISTS last_error_code TEXT`);
 await db.query('COMMIT');console.log('Worker explanations installed. No switches or posts changed.');
}catch{await db.query('ROLLBACK');process.exitCode=1;console.error('Diagnostic storage needs review. No switches or posts changed.');}
finally{db.release();await pool.end();}

import pg from 'pg';
import {WeeklyMarketingEmail} from '../lib/weekly-marketing-email.mjs';
import {protectDatabasePool} from '../lib/database-pool-safety.mjs';
const [flag,...extra]=process.argv.slice(2);
if(extra.length||!['--install','--status','--enable','--disable','--test','--preview'].includes(flag))throw Error('Choose a weekly marketing report action.');
const pool=protectDatabasePool(new pg.Pool({connectionString:process.env.DATABASE_URL})),worker=new WeeklyMarketingEmail(pool);
try{const result=flag==='--install'?await worker.install():flag==='--status'?await worker.status():flag==='--enable'?await worker.setEnabled(true,{confirm:true}):flag==='--disable'?await worker.setEnabled(false,{confirm:true}):flag==='--test'?await worker.run({test:true,confirm:true}):await worker.preview();console.log(JSON.stringify(result));}
catch{console.error('Weekly marketing report needs review.');process.exitCode=1;}finally{await pool.end();}

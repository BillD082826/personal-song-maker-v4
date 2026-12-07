import pg from 'pg';
import {stagingConfig,StagingConfigError} from './config.mjs';
import {createStagingApp} from './app.mjs';
let pool,server;
try{
 const config=stagingConfig(process.env);
 pool=new pg.Pool({connectionString:config.databaseUrl,max:5,connectionTimeoutMillis:10000,idleTimeoutMillis:30000});
 const result=await createStagingApp({pool,env:process.env});
 server=result.app.listen(Number(process.env.PORT||3084),'0.0.0.0',()=>console.log('Isolated app-sales staging ready. PayPal sandbox only; live checkout closed.'));
 server.on('error',()=>{console.error('Staging listener could not start.');pool.end().finally(()=>process.exit(1));});
}catch(error){console.error(error instanceof StagingConfigError?error.message:'Staging could not initialize its private database. Check host configuration.');await pool?.end();process.exitCode=1;}
let stopping=false;
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{if(stopping)return;stopping=true;const finish=()=>Promise.resolve(pool?.end()).finally(()=>process.exit(0));if(server)server.close(finish);else finish();setTimeout(()=>process.exit(1),10000).unref();});

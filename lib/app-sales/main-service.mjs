import {appDatabaseOptions} from './database-config.mjs';
import {installAppSalesRoutes} from './routes.mjs';

// App-sales failures must neither use nor interrupt song database startup.
export function prepareMainAppSales(app,{env=process.env,Pool,protect=pool=>pool,log=message=>console.error(message),routesFactory=installAppSalesRoutes,...options}) {
 let pool,routes;
 try {
  if(env.APP_SALES_ENABLED==='true')pool=protect(new Pool(appDatabaseOptions(env)));
  routes=routesFactory(app,{...options,pool,env});
 } catch {
  if(pool)void Promise.resolve(pool.end()).catch(()=>{});
  log('App-sales configuration is incomplete. App checkout is unavailable; song services are unchanged.');
  routes=routesFactory(app,{...options,pool:null,env:{...env,APP_SALES_ENABLED:'false'}});
 }
 return {routes,async initialize(){
  try{await routes.install();return {ready:true};}
  catch{log('App-sales database setup failed. App checkout remains unavailable; song services are unchanged.');return {ready:false};}
 }};
}

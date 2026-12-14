function identity(value) {
 let u;try{u=new URL(value);}catch{}
 if(!u||!['postgres:','postgresql:'].includes(u.protocol)||!u.hostname||u.pathname.length<2||u.hash)throw Error('Configure a dedicated PostgreSQL database for app sales.');
 return u.hostname.toLowerCase()+':'+(u.port||'5432')+'/'+decodeURIComponent(u.pathname.slice(1));
}
export function appDatabaseOptions(env) {
 const appIdentity=identity(env.APPS_DATABASE_URL);
 if(env.DATABASE_URL&&identity(env.DATABASE_URL)===appIdentity)throw Error('App sales cannot use the song database, even with different credentials.');
 return {connectionString:env.APPS_DATABASE_URL,max:4,connectionTimeoutMillis:10000,statement_timeout:15000,query_timeout:20000,idleTimeoutMillis:10000,keepAlive:true};
}

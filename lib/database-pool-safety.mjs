// Keep a dropped checked-out PostgreSQL connection from becoming an uncaught
// EventEmitter error. Queries still reject; no transaction or write is replayed.
const protectedPools=new WeakSet(),protectedClients=new WeakSet(),failedClients=new WeakSet();
export const databaseClientFailed=client=>Boolean(client&&failedClients.has(client));
export function protectDatabasePool(pool,{log=message=>console.error(message)}={}){
 if(!pool||protectedPools.has(pool))return pool;
 protectedPools.add(pool);
 const report=()=>{try{log('Database connection interrupted; affected operation requires review.');}catch{}};
 pool.on('connect',client=>{
  if(protectedClients.has(client))return;
  protectedClients.add(client);
  client.on('error',()=>{failedClients.add(client);report();});
 });
 // pg reports failures on idle clients through the pool instead of a query.
 pool.on('error',report);
 return pool;
}

export function postingPoolOptions(connectionString){return {connectionString,max:6,connectionTimeoutMillis:10000,statement_timeout:15000,query_timeout:20000,idleTimeoutMillis:10000,maxLifetimeSeconds:300,keepAlive:true,keepAliveInitialDelayMillis:5000};}

export function databaseFailure(error){
 if(!error)return false;
 return error.workerCode==='database_connection'||/^(08|57P0[123])/.test(String(error.code||''))||['ECONNRESET','ECONNREFUSED','EPIPE','ETIMEDOUT'].includes(error.code)||/^(Connection terminated|Connection ended|Client has encountered a connection error|Query read timeout|timeout exceeded when trying to connect)/i.test(error.message||'')||Boolean(error.cause&&error.cause!==error&&databaseFailure(error.cause));
}

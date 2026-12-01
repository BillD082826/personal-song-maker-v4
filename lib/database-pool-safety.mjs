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

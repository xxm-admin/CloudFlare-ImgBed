const TIME="coalesce(timestamp,CAST(json_extract(metadata,'$.TimeStamp') AS INTEGER))";
const SIZE="CAST(json_extract(metadata,'$.FileSizeBytes') AS INTEGER)";
const IMAGES="coalesce(channel,json_extract(metadata,'$.Channel'))='CloudflareR2' AND (coalesce(file_type,json_extract(metadata,'$.FileType')) LIKE 'image/%' OR coalesce(file_type,json_extract(metadata,'$.FileType')) LIKE 'video/%')";
const TTL=10*60*1000;
export class CleanupStore {
 constructor(db,{now=()=>Date.now(),id=()=>crypto.randomUUID()}={}){this.db=db;this.now=now;this.id=id;}
 async lock(scope,name,kind='writer'){
  const owner=kind+':'+this.id(),now=this.now();
  const result=await this.db.prepare(`INSERT INTO image_guard_locks(scope,name,owner,expires_at) VALUES(?,?,?,?)
   ON CONFLICT(scope,name) DO UPDATE SET owner=excluded.owner,expires_at=excluded.expires_at WHERE image_guard_locks.expires_at<=?`)
   .bind(scope,name,owner,now+TTL,now).run();
  return result.meta.changes?{scope,name,owner}:null;
 }
 async renew(lock){const result=await this.db.prepare('UPDATE image_guard_locks SET expires_at=? WHERE scope=? AND name=? AND owner=? AND expires_at>?')
  .bind(this.now()+TTL,lock.scope,lock.name,lock.owner,this.now()).run();return result.meta.changes===1;}
 async unlock(lock){await this.db.prepare('DELETE FROM image_guard_locks WHERE scope=? AND name=? AND owner=?').bind(lock.scope,lock.name,lock.owner).run();}
 async state(){return this.db.prepare('SELECT * FROM image_guard_cleanup WHERE id=1').first();}
 async status(active,status){await this.db.prepare('UPDATE image_guard_cleanup SET active=?,last_status=?,last_run=? WHERE id=1').bind(active?1:0,status,this.now()).run();}
 async bytes(){
  // Reuse the original incrementally maintained channel totals; never scan all files.
  const ready=await this.db.prepare('SELECT ready FROM file_summary_state WHERE ready=1').first();
  if(!ready)throw Error('INVENTORY_SUMMARIES_UNAVAILABLE');
  const row=await this.db.prepare("SELECT coalesce(sum(usedMB),0)*1048576 AS bytes FROM file_usage WHERE kind='CloudflareR2'").first();
  const bytes=Math.round(row.bytes);
  if(!Number.isSafeInteger(bytes)||bytes<0)throw Error('INVENTORY_BYTES_UNAVAILABLE');
  return bytes;
 }
 async candidates(cutoff,limit){
  const result=await this.db.prepare(`SELECT id AS key,${SIZE} AS size,${TIME} AS uploadedAt FROM files
   WHERE ${IMAGES} AND ${TIME}>0 AND ${TIME}<? AND ${SIZE}>0 ORDER BY ${TIME},id LIMIT ?`).bind(cutoff,limit).all();
  return result.results;
 }
 async confirm(item){
  return this.db.prepare(`SELECT id AS key,value,metadata,${SIZE} AS size,${TIME} AS uploadedAt FROM files WHERE id=? AND ${IMAGES}`)
   .bind(item.key).first();
 }
 async remove(record){
  const result=await this.db.batch([
   this.db.prepare('DELETE FROM files WHERE id=? AND value IS ? AND metadata=?').bind(record.key,record.value,record.metadata),
   // D1 batch is transactional; changes() refers to the preceding conditional DELETE.
   this.db.prepare('UPDATE image_guard_cleanup SET deleted_count=deleted_count+changes(),deleted_bytes=deleted_bytes+?*changes() WHERE id=1').bind(record.size)
  ]);
  return result[0].meta.changes===1;
 }
}

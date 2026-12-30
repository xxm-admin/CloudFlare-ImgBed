import {limits} from './policy.mjs';
export class QuotaStore{
 constructor(db,accountId,{now=()=>Date.now()}={}){if(!/^[a-f0-9]{32}$/i.test(accountId||''))throw Error('INVALID_ACCOUNT_ID');this.db=db;this.accountId=accountId;this.now=now;}
 async snapshot(s){
  if(!s||!['periodStart','periodEnd','classA','classB','unknownRequests','storageBytes','checkedAt','coveredThrough','validUntil'].every(k=>Number.isSafeInteger(s[k])&&s[k]>=0)||s.periodEnd<=s.periodStart||s.validUntil>s.periodEnd||s.validUntil<=s.checkedAt||!Array.isArray(s.unknownActions))throw Error('INVALID_QUOTA_SNAPSHOT');
  const result=await this.db.prepare(`INSERT INTO image_guard_quota(account_id,period_start,period_end,cloud_a,cloud_b,unknown_requests,unknown_actions,storage_bytes,checked_at,covered_through,valid_until)
   SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM image_guard_quota WHERE account_id=? AND period_start<>? AND period_end>? AND period_start<?)
   ON CONFLICT(account_id,period_start) DO UPDATE SET
   cloud_a=max(cloud_a,excluded.cloud_a),cloud_b=max(cloud_b,excluded.cloud_b),unknown_requests=max(unknown_requests,excluded.unknown_requests),
   unknown_actions=excluded.unknown_actions,storage_bytes=excluded.storage_bytes,checked_at=excluded.checked_at,covered_through=excluded.covered_through,valid_until=excluded.valid_until
   WHERE image_guard_quota.period_end=excluded.period_end AND excluded.checked_at>image_guard_quota.checked_at`)
   .bind(this.accountId,s.periodStart,s.periodEnd,s.classA,s.classB,s.unknownRequests,JSON.stringify(s.unknownActions),s.storageBytes,s.checkedAt,s.coveredThrough,s.validUntil,this.accountId,s.periodStart,s.periodStart,s.periodEnd).run();
  if(!result.meta.changes)throw Error('SNAPSHOT_OLD_OR_PERIOD_CONFLICT');
 }
 async state(){return this.db.prepare('SELECT * FROM image_guard_quota WHERE account_id=? AND period_start<=? AND period_end>? ORDER BY period_start DESC LIMIT 1').bind(this.accountId,this.now(),this.now()).first();}
 async reserve(kind,units){
  if(!['A','B'].includes(kind)||!Number.isInteger(units)||units<1||units>64)throw Error('INVALID_RESERVATION');
  const column=kind==='A'?'reserved_a':'reserved_b',cloud=kind==='A'?'cloud_a':'cloud_b',limit=kind==='A'?limits.classAStop:limits.classBStop,now=this.now();
  const result=await this.db.prepare(`UPDATE image_guard_quota SET ${column}=${column}+? WHERE account_id=? AND period_start<=? AND period_end>?
   AND valid_until>? AND ${cloud}+unknown_requests+${column}+?<=?
   RETURNING period_start,period_end,valid_until`).bind(units,this.accountId,now,now,now,units,limit).all();
  return result.results?.[0]||null;
 }
}

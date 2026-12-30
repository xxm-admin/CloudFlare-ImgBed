import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile} from 'node:fs/promises';
export async function database(schemaUrl,guardUrl){
 const program=`import sys,json,sqlite3
db=sqlite3.connect(':memory:'); db.row_factory=sqlite3.Row
for line in sys.stdin:
 try:
  req=json.loads(line); result=[]
  if 'script' in req: db.executescript(req['script'])
  else:
   db.execute('BEGIN')
   for op in req['ops']:
    cur=db.execute(op['sql'],op.get('args',[]))
    rows=[dict(r) for r in cur.fetchall()] if cur.description else []
    changed=db.execute('SELECT changes()').fetchone()[0]
    result.append({'results':rows,'meta':{'changes':changed}})
   db.commit()
  print(json.dumps({'id':req['id'],'result':result}),flush=True)
 except Exception as e:
  db.rollback();print(json.dumps({'id':req['id'],'error':str(e)}),flush=True)
`;
 const child=spawn('python',['-u','-c',program],{stdio:['pipe','pipe','pipe'],env:{...process.env,PYTHONIOENCODING:'utf-8'}});
 const pending=new Map();let sequence=0;
 const lines=createInterface({input:child.stdout});lines.on('line',line=>{const r=JSON.parse(line),p=pending.get(r.id);pending.delete(r.id);r.error?p.reject(Error(r.error)):p.resolve(r.result);});
 child.on('error',e=>{for(const p of pending.values())p.reject(e);pending.clear();});
 child.on('exit',code=>{for(const p of pending.values())p.reject(Error('SQLite test engine exited '+code));pending.clear();});
 const call=payload=>new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});child.stdin.write(JSON.stringify({id,...payload})+'\n');});
 const db={prepare(sql){return{sql,args:[],bind(...args){this.args=args;return this;},async run(){return(await call({ops:[this]}))[0];},async all(){return this.run();},async first(){return(await this.run()).results[0]??null;}};},async batch(ops){return call({ops});},async close(){child.stdin.end();await new Promise(r=>child.once('exit',r));lines.close();}};
 try{
  await call({script:await readFile(schemaUrl,'utf8')});
  await call({script:await readFile(guardUrl,'utf8')});
 }catch(error){await db.close();throw error;}
 return db;
}

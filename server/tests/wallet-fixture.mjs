import { mkdtempSync, cpSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import http from 'node:http';
export async function fixture() {
  const source = join(dirname(fileURLToPath(import.meta.url)), '..');
  const dir = mkdtempSync(join(tmpdir(), 'wallet-test-'));
  for (const file of ['server.js','push.js','payroll.js','schoolbook.js','elder.js','parent-health.js','wallet-analytics.js','package.json','public']) cpSync(join(source,file), join(dir,file), {recursive:true});
  const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const currentMonth = today.slice(0,7);
  const shift = n => { const d = new Date(currentMonth+'-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth()+n); return d.toISOString().slice(0,7); };
  const entries = [];
  const add = (id,walletId,type,amountCents,dateKey,category) => entries.push({id,seq:entries.length+1,walletId,type,amountCents,dateKey,category,ts:Date.parse(dateKey+'T04:00:00Z')+entries.length,time:'12:00',by:walletId==='a'?'测试阿姨甲':'测试阿姨乙'});
  add('topup-a','a','topup',5000000,today,'充值');
  add('topup-b','b','topup',3000000,today,'充值');
  add('expense-a','a','expense',-12345,today,'买菜');
  add('expense-b','b','expense',-24567,today,'水果');
  add('refund-a','a','adjust',300,today,'退货退款');
  add('old-a','a','expense',-5600,shift(-1)+'-10','日用品');
  add('old-b','b','expense',-98700,shift(-1)+'-12','育儿教育');
  add('legacy',undefined,'expense',-50000,shift(-3)+'-10','旧分类');
  add('former','former','expense',-100000,shift(-14)+'-10','交通出行');
  for (let i=0;i<240;i++) add('bulk-'+i, i%2?'a':'b','expense',-100,shift(-4)+'-15',['买菜','水果','日用品','育儿教育','交通出行'][i%5]);
  writeFileSync(join(dir,'data.json'), JSON.stringify({records:[],summaries:{},meta:{seq:entries.length},wallet:{entries},staff:[{id:'a',name:'测试阿姨甲',active:true,careRole:'careA',loginCode:'a-fixture'},{id:'b',name:'测试阿姨乙',active:true,careRole:'careB',loginCode:'b-fixture'},{id:'former',name:'历史成员',active:false}]}));
  const reserve=http.createServer();await new Promise(r=>reserve.listen(0,'127.0.0.1',r));const port=reserve.address().port;await new Promise(r=>reserve.close(r));
  const base=`http://127.0.0.1:${port}`;
  const child=spawn(process.execPath,[join(dir,'server.js')],{env:{...process.env,PORT:String(port),HOST:'127.0.0.1',ACCESS_PASSWORD:'family-fixture',VIEWER_PASSWORD:'viewer-fixture',WALLET_PASSWORD:'wallet-fixture',ADMIN_PASSWORD:'admin-fixture',READ_TOKEN:'read-fixture',SESSION_SECRET:'wallet-fixture-session'},stdio:'ignore'});
  const stop=async()=>{if(child.exitCode===null){const done=new Promise(r=>child.once('exit',r));child.kill('SIGTERM');await done;}rmSync(dir,{recursive:true,force:true});};
  for(let i=0;i<100;i++){try{if((await fetch(base+'/api/health')).ok)return {base,entries,today,currentMonth,shift,stop};}catch{}await new Promise(r=>setTimeout(r,50));}
  await stop();throw Error('fixture server did not start');
}

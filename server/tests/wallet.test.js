import test from 'node:test';
import assert from 'node:assert/strict';
import { walletAnalytics } from '../wallet-analytics.js';
import { fixture } from './wallet-fixture.mjs';

test('monthly totals: cents, category fallback, gaps, year boundary, topups/refunds excluded',()=>{
  const entries=[{type:'expense',amountCents:-101,dateKey:'2025-12-31',category:'买菜'},{type:'expense',amountCents:-202,dateKey:'2026-02-01',category:'旧分类'},{type:'topup',amountCents:99999,dateKey:'2026-02-01'},{type:'adjust',amountCents:101,dateKey:'2026-02-01'},{type:'expense',amountCents:-1,dateKey:'bad'}];
  const a=walletAnalytics(entries,'2026-02',['买菜','其他']);
  assert.equal(a.months.length,12);
  assert.equal(a.months.find(m=>m.month==='2025-12').totalCents,101);
  assert.deepEqual(a.months.at(-2),{month:'2026-01',totalCents:0,categories:{}});
  assert.deepEqual(a.months.at(-1),{month:'2026-02',totalCents:202,categories:{其他:202}});
  const empty=walletAnalytics([],'2026-02',['其他']);
  assert.equal(empty.months.length,12);assert(empty.months.every(m=>m.totalCents===0));
});

test('all four roles share balances, complete statistics and paged entries; writes stay protected',async t=>{
  const f=await fixture();t.after(f.stop);
  const req=(path,cookie='',method='GET',body)=>fetch(f.base+path,{method,headers:{cookie,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
  const login=async pw=>(await req('/api/login','','POST',{password:pw})).headers.get('set-cookie').split(';')[0];
  assert.equal((await req('/api/wallet')).status,401);
  const a=await login('a-fixture'),b=await login('b-fixture'),viewer=await login('viewer-fixture'),family=await login('family-fixture');
  let baseline;
  for(const cookie of [a,b,viewer,family]){
    const response=await req('/api/wallet?limit=2',cookie);assert.equal(response.status,200);
    const w=await response.json();
    assert.equal(w.entries.length,2);assert.equal(w.totalEntries,249);assert.equal(w.nextOffset,2);
    assert.equal(w.wallets.length,4);assert.equal(w.spentThisMonthCents,36912);assert.equal(w.scoped,false);
    assert.equal(w.analytics.months.length,15);
    assert.equal(w.analytics.months.find(m=>m.month===f.shift(-4)).totalCents,24000);
    assert.equal(w.analytics.months.find(m=>m.month===f.shift(-2)).totalCents,0);
    assert.equal(w.analytics.months.find(m=>m.month===f.shift(-3)).categories['其他'],50000);
    assert.equal(w.analytics.months.at(-1).totalCents,w.spentThisMonthCents);
    for(const row of w.analytics.months)assert.equal(row.totalCents,Object.values(row.categories).reduce((x,y)=>x+y,0));
    const shared={wallets:w.wallets,analytics:w.analytics,entries:w.entries};
    if(baseline)assert.deepEqual(shared,baseline);else baseline=shared;
    const feed=await (await req('/api/feed',cookie)).json();assert.equal(feed.wallet.entries.length,249);
    assert.equal(feed.wallet.wallets.length,4);
  }
  const read=await (await req('/api/wallet',viewer)).json();assert.equal(read.permissions.readOnly,true);assert.equal(read.permissions.manage,false);
  assert.equal((await (await req('/api/wallet',a)).json()).permissions.ownWalletId,'a');
  const all=[];let offset=0;
  while(offset!==null){const page=await (await req('/api/wallet?limit=100&offset='+offset,a)).json();all.push(...page.entries);offset=page.nextOffset;}
  assert.equal(new Set(all.map(e=>e.id)).size,249);assert(all.some(e=>e.id==='former'));
  const selected=await (await req('/api/wallet?wallet=b',a)).json();assert(selected.entries.every(e=>e.walletId==='b'));assert.equal(selected.wallets.length,4);
  for(const cookie of [a,b]){
    assert.equal((await req('/api/wallet/topup',cookie,'POST',{amount:1})).status,403);
    assert.equal((await req('/api/wallet/threshold',cookie,'POST',{thresholdCents:1})).status,403);
    assert.equal((await req('/api/wallet/expense-a',cookie,'DELETE')).status,403);
  }
  for(const [cookie,id] of [[a,'expense-b'],[b,'expense-a']]){
    assert.equal((await req('/api/wallet/'+id+'/edit',cookie,'POST',{amountCents:1})).status,403);
    assert.equal((await req('/api/wallet/'+id+'/refund',cookie,'POST',{amountCents:1})).status,403);
  }
  for(const path of ['/api/wallet/expense','/api/wallet/expense-a/edit','/api/wallet/expense-a/refund','/api/wallet/topup'])assert.equal((await req(path,viewer,'POST',{amountCents:1})).status,403);
  const added=await (await req('/api/wallet/expense',a,'POST',{amountCents:123,category:'玩具',walletId:'b',dateKey:f.today})).json();assert.equal(added.entry.walletId,'a');
  assert.equal((await req('/api/wallet/expense-a/edit',a,'POST',{amountCents:12346})).status,200);
  assert.equal((await req('/api/wallet/old-a/refund',a,'POST',{amountCents:100})).status,200);
  const after=await (await req('/api/wallet',viewer)).json();assert.equal(after.spentThisMonthCents,37036);assert.equal(after.analytics.months.at(-1).totalCents,37036);
  const unlock=await req('/api/wallet/unlock',family,'POST',{password:'wallet-fixture'});const managed=family+'; '+unlock.headers.get('set-cookie').split(';')[0];
  assert.equal((await req('/api/wallet/topup',managed,'POST',{walletId:'b',amountCents:100})).status,200);
});

import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './wallet-fixture.mjs'

test('care roles, draft isolation, parent overview and stale updates', async t => {
  const f=await fixture()
  t.after(f.stop)
  const request=(cookie='',body,path='/api/daily-care')=>fetch(f.base+path,{
    headers:{cookie,'Content-Type':'application/json'},
    method:body?'POST':'GET',body:body?JSON.stringify(body):undefined
  })
  const login=async password=>{
    const response=await request('',{password},'/api/login')
    assert.equal(response.status,200)
    return response.headers.get('set-cookie').split(';')[0]
  }
  assert.equal((await request()).status,401)
  const [a,b,parent,viewer]=await Promise.all(['a','b','family','viewer'].map(v=>login(v+'-fixture')))
  const read=async c=>(await request(c)).json()
  const initial=await read(a)
  assert.equal(initial.mine,'careA')
  assert.equal((await read(b)).mine,'careB')
  assert.equal((await read(parent)).canReview,true)
  const draft={role:'careA',dateKey:initial.today,version:0,status:'draft',form:{baby:'大宝',growth:'示例绘本'}}
  for(const c of [b,parent,viewer])assert.equal((await request(c,draft)).status,403)
  assert.equal((await request(a,draft)).status,200)
  assert.equal((await request(a,draft)).status,409)
  assert.equal((await read(b)).records.length,0)
  assert.equal((await read(parent)).records[0].form.baby,'大宝')
})

import { chromium } from 'playwright';
import { mkdtempSync, cpSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const source=join(dirname(fileURLToPath(import.meta.url)),'..');
const output=join(source,'..','outputs','parents-health');mkdirSync(output,{recursive:true});
const dir=mkdtempSync(join(tmpdir(),'parents-ui-'));
for(const file of ['server.js','push.js','payroll.js','schoolbook.js','elder.js','parent-health.js','wallet-analytics.js','package.json','public'])cpSync(join(source,file),join(dir,file),{recursive:true});
const mock=http.createServer(async(req,res)=>{let raw='';for await(const c of req)raw+=c;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({model:'fixture',choices:[{message:{content:raw.includes('image_url')?'测试报告：请人工核对。':'根据 [档案]，请携带病历向医生确认复诊安排。此回答仅为测试。'}}]}));});
await new Promise(r=>mock.listen(0,'127.0.0.1',r));
const reserve=http.createServer();await new Promise(r=>reserve.listen(0,'127.0.0.1',r));const port=reserve.address().port;await new Promise(r=>reserve.close(r));
const base=`http://127.0.0.1:${port}`;
writeFileSync(join(dir,'data.json'),JSON.stringify({records:[],summaries:{},meta:{seq:0,aiProviders:[{id:'fixture',name:'测试模型',model:'fixture',apiKey:'fixture-only',baseUrl:`http://127.0.0.1:${mock.address().port}`,kind:'openai',enabled:true,use:'both'}]}}));
const child=spawn(process.execPath,[join(dir,'server.js')],{env:{...process.env,PORT:String(port),HOST:'127.0.0.1',WALLET_PASSWORD:'wallet-fixture',ACCESS_PASSWORD:'family-fixture',ADMIN_PASSWORD:'admin-fixture',SESSION_SECRET:'fixture-only'},stdio:'ignore'});
let browser;
try{
 for(let i=0;i<100;i++){try{if((await fetch(base+'/api/health')).ok)break;}catch{}await new Promise(r=>setTimeout(r,50));}
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.request.post(base+'/api/login',{data:{password:'family-fixture'}});
 await page.goto(base+'/parents');await page.getByRole('heading',{name:'解锁父母健康档案'}).waitFor();
 await page.locator('[name=password]').fill('admin-fixture');await page.getByRole('button',{name:'解锁档案',exact:true}).click();
 await page.locator('#content:not([hidden])').waitFor();
 await page.screenshot({path:join(output,'desktop-empty.png'),fullPage:true});
 await page.getByRole('button',{name:'编辑健康档案'}).click();await page.locator('[name=name]').fill('父亲（测试）');await page.locator('[name=birthDate]').fill('1955-01-01');await page.locator('[name=conditions]').fill('测试档案：高血压，待核对病历');await page.locator('[name=allergies]').fill('未知');await page.locator('[name=doctor]').fill('测试医院 · 骨科');await page.locator('[name=carePlan]').fill('核对出院小结与复诊安排');await page.getByRole('button',{name:'保存记录',exact:true}).click();await page.locator('dialog:not([open])').waitFor({state:'attached'});
 await page.getByRole('button',{name:'添加第一份病历'}).click();await page.locator('[name=title]').fill('测试住院记录');await page.locator('[name=content]').fill('仅用于界面测试，非真实患者。\n诊疗以医生医嘱为准。');
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lS8AAAAASUVORK5CYII=','base64');
 await page.locator('#fileInput').setInputFiles({name:'测试原件.png',mimeType:'image/png',buffer:png});await page.getByRole('button',{name:'识别文字',exact:true}).waitFor();await page.locator('#ocrConsent').check();await page.getByRole('button',{name:'识别文字',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[name=content]').value.includes('测试报告'));await page.locator('[name=verified]').check();await page.getByRole('button',{name:'保存记录',exact:true}).click();await page.locator('dialog:not([open])').waitFor({state:'attached'});
 await page.locator('#navigation [data-tab=records]').click();await page.getByRole('heading',{name:'测试住院记录'}).waitFor();assert.equal(await page.locator('.file-links a').count(),1);
 await page.locator('#navigation [data-tab=medications]').click();await page.getByRole('button',{name:'添加用药'}).click();await page.locator('[name=name]').fill('测试药物（非处方建议）');await page.locator('[name=dose]').fill('照抄医生处方');await page.locator('[name=schedule]').fill('照抄原医嘱');await page.locator('[name=sourceId]').selectOption({label:(await page.locator('[name=sourceId] option').nth(1).textContent())});await page.getByRole('button',{name:'保存记录',exact:true}).click();await page.locator('dialog:not([open])').waitFor({state:'attached'});
 await page.getByRole('button',{name:'记录实际服药'}).click();await page.getByRole('button',{name:'保存记录',exact:true}).click();await page.locator('dialog:not([open])').waitFor({state:'attached'});await page.getByRole('button',{name:'撤销',exact:true}).waitFor();
 await page.getByRole('button',{name:'记录健康情况'}).click();await page.locator('[name=systolic]').fill('135');await page.locator('[name=diastolic]').fill('82');await page.locator('[name=pulse]').fill('72');await page.getByRole('button',{name:'保存记录',exact:true}).click();await page.locator('dialog:not([open])').waitFor({state:'attached'});
 await page.locator('#navigation [data-tab=followups]').click();await page.getByRole('button',{name:'添加待办'}).click();await page.locator('[name=title]').fill('测试复诊：带齐出院资料');await page.getByRole('button',{name:'保存记录',exact:true}).click();await page.locator('dialog:not([open])').waitFor({state:'attached'});await page.getByRole('button',{name:'标记完成',exact:true}).click();await page.getByRole('button',{name:'标记未完成',exact:true}).waitFor();
 await page.locator('#navigation [data-tab=assistant]').click();await page.locator('#question').fill('帮我整理复诊问题');await page.locator('#aiConsent').check();await page.getByRole('button',{name:'发送问题'}).click();await page.locator('.chat-answer').waitFor();assert((await page.locator('.chat-answer').textContent()).includes('[档案]'));await page.reload();await page.locator('#content:not([hidden])').waitFor();await page.locator('#navigation [data-tab=assistant]').click();await page.locator('.chat-answer').waitFor();
 await page.locator('#patients button').nth(1).click();assert.equal(await page.locator('.chat-answer').count(),0);await page.locator('#patients button').first().click();await page.locator('.chat-answer').waitFor();
 await page.screenshot({path:join(output,'desktop-chat-test.png'),fullPage:true});
 await page.locator('#navigation [data-tab=overview]').click();await page.screenshot({path:join(output,'desktop-populated-test.png'),fullPage:true});
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:join(output,'mobile-test.png'),fullPage:true});
 for(const name of ['overview','records','medications','observations','followups','assistant']){await page.locator(`#navigation [data-tab=${name}]`).click();const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);assert(!overflow,`${name} has mobile overflow`);}
 assert.deepEqual(errors,[]);console.log('PASS: unlock, profile, upload/OCR review, medical record, medication/dose, measurements, followup completion, chat persistence, family switching, mobile overflow, no browser errors.');
}finally{if(browser)await browser.close();const exit=new Promise(r=>child.once('exit',r));child.kill('SIGTERM');await exit;await new Promise(r=>mock.close(r));rmSync(dir,{recursive:true,force:true});}

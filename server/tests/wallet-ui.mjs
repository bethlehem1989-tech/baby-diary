import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join,dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixture } from './wallet-fixture.mjs';
const f=await fixture();
const output=join(dirname(fileURLToPath(import.meta.url)),'../../outputs/ledger-update');mkdirSync(output,{recursive:true});
const browser=await chromium.launch({headless:true});
const errors=[];
try {
  for (const [role,password] of [['a','a-fixture'],['b','b-fixture'],['viewer','viewer-fixture'],['admin','family-fixture']]) {
    const context=await browser.newContext({viewport:role==='admin'?{width:1440,height:1000}:{width:390,height:844}});
    const page=await context.newPage();page.on('pageerror',e=>errors.push(role+': '+e.message));
    await page.request.post(f.base+'/api/login',{data:{password}});
    await page.goto(f.base+(role==='admin'?'/admin#/ledger':'/'));
    await page.locator('#walletAnalytics .wa-panel').first().waitFor({state:'attached'});
    if(role!=='admin'){
      assert((await page.locator('#walletCard').textContent()).includes('测试阿姨甲'));
      assert((await page.locator('#walletCard').textContent()).includes('测试阿姨乙'));
      await page.locator('#walletDetails').click();
    }
    await page.getByRole('heading',{name:'每月总支出',exact:true}).waitFor();
    assert.equal(await page.locator('#walletAnalytics .wa-chart>svg, #walletAnalytics .wa-pie').count(),3);
    assert((await page.locator('#walletAnalytics .wa-total').textContent()).includes('369.12'));
    if(role==='viewer')assert.equal(await page.locator('#ledgerList .del').count(),0);
    if(role==='a'||role==='b'){
      const mine=role==='a'?'expense-a':'expense-b',other=role==='a'?'expense-b':'expense-a';
      assert.equal(await page.locator(`[data-editled="${mine}"]`).count(),1);
      assert.equal(await page.locator(`[data-editled="${other}"]`).count(),0);
    }
    await page.getByLabel('支出构成月份').selectOption(f.shift(-1));
    assert((await page.locator('.wa-month-total').textContent()).includes('1,043.00'));
    await page.getByLabel('支出构成月份').selectOption(f.shift(-2));
    assert((await page.locator('#walletAnalytics').textContent()).includes('这个月暂无支出记录'));
    await page.getByLabel('支出构成月份').selectOption(f.shift(-3));
    assert.equal(await page.locator('.wa-pie circle').count(),1);
    await page.getByLabel('支出构成月份').selectOption(f.currentMonth);
    await page.getByLabel('趋势范围').selectOption('6');
    assert.equal(await page.locator('#walletAnalytics .wa-panel').first().locator('polyline').count(),1);
    const categories=page.locator('[data-wa-category]');assert.equal(await categories.count(),6);
    await categories.first().click();assert.equal(await categories.first().getAttribute('aria-pressed'),'false');
    await page.getByLabel('趋势范围').selectOption('all');
    assert.equal(await page.locator('[data-wa-range]').inputValue(),'all');
    await page.getByLabel('趋势范围').selectOption('12');
    await categories.first().click();
    await page.locator('#ledgerMore').click();await page.waitForFunction(()=>document.querySelectorAll('#ledgerList .led-item').length===200);
    await page.locator('#ledgerMore').click();await page.waitForFunction(()=>document.querySelectorAll('#ledgerList .led-item').length===249);
    assert.equal(await page.locator('#ledgerMore').isVisible(),false);
    if(role!=='admin'){
      await page.locator('#tabbar [data-tab=today]').click();
      await page.locator('#tabbar [data-tab=mine]').click();
      await page.getByRole('heading',{name:'每月总支出',exact:true}).waitFor();
    }
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,role+' page overflow');
    await page.locator('#walletAnalytics').screenshot({path:join(output,role+'-analytics.png')});
    if(role==='a'){
      await page.setViewportSize({width:360,height:800});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'360px overflow');

      const current=await (await page.request.get(f.base+'/api/wallet')).json();
      await page.evaluate(w=>{w.analytics.months=[{month:w.analytics.currentMonth,totalCents:0,categories:{}}];w.spentThisMonthCents=0;w.entries=[];w.totalEntries=0;WalletCharts.mount(document.querySelector('#walletAnalytics'),w);},current);
      assert((await page.locator('#walletAnalytics').textContent()).includes('这个月暂无支出记录'));
      await page.locator('#walletAnalytics').screenshot({path:join(output,'empty-analytics.png')});
    }
    await context.close();
  }
  assert.deepEqual(errors,[]);
  console.log('PASS: four roles, shared balances and entries, write controls, three charts, month/range selection, category toggles, complete history, tab switching, empty states, 360/390px layout, no browser errors.');
} finally {await browser.close();await f.stop();}

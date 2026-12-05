import { chromium, expect } from '@playwright/test';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const root=fileURLToPath(new URL('../../',import.meta.url));
const dist=path.join(root,'04_FRONTEND_WEB','dist');
const out=path.join(root,'qa-results','browser');
await fs.mkdir(out,{recursive:true});
assert.equal(process.env.HRP_REAL_DB,'1');
assert.equal(new URL(process.env.SUPABASE_DATABASE_URL).hostname,'127.0.0.1');
assert.equal(new URL(process.env.SUPABASE_DATABASE_URL).pathname,'/hrp_qa_history');
process.env.HRPAYROLL_JWT_SECRET='qa-browser-disposable-only-secret-123456789';
const {default:api}=await import('../../03_BACKEND_API/api.mjs');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const server=http.createServer(async(req,res)=>{try{
 const url=new URL(req.url,'http://127.0.0.1');
 if(url.pathname.startsWith('/api/')){const chunks=[];for await(const c of req)chunks.push(c);const r=await api(new Request(url,{method:req.method,headers:req.headers,body:['GET','HEAD'].includes(req.method)?undefined:Buffer.concat(chunks)}));res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));return;}
 let f=path.resolve(dist,'.'+decodeURIComponent(url.pathname));if(!f.startsWith(dist+path.sep))f=path.join(dist,'index.html');try{if(!(await fs.stat(f)).isFile())throw Error();}catch{f=path.join(dist,'index.html');}res.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'});res.end(await fs.readFile(f));
}catch(e){res.writeHead(500);res.end('QA server error');}});
await fs.access(path.join(dist,'index.html'));
await new Promise((ok,bad)=>server.once('error',bad).listen(0,'127.0.0.1',ok));
const base=`http://127.0.0.1:${server.address().port}`;
const accounts=['admin','ceo1','cfo1','hr1','acc1','head1','fm1','nv010','sx010','hr2','acc2','head2','head3','head4','fm2'];
const results=[];let browser;
try{
 // HRP_CHROME_PATH lets the suite use an installed Chrome when the Playwright CDN is unreachable.
 browser=await chromium.launch(process.env.HRP_CHROME_PATH?{executablePath:process.env.HRP_CHROME_PATH}:{});
 for(const username of accounts){const context=await browser.newContext();await context.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 page.on('response',response=>{const url=new URL(response.url());if(url.origin===base&&url.pathname.startsWith('/api/')&&response.status()>=500)errors.push(`${url.pathname}: HTTP ${response.status()}`);});
 let status='PASS',detail='';
 try{
 await page.goto(base);await page.getByLabel('Tên đăng nhập').fill(username);await page.locator('input[name=password]').fill('Demo@12345678');
 const login=page.waitForResponse(r=>r.url().endsWith('/api/auth/login'));await page.locator('button[type=submit]').click();assert.equal((await login).status(),200);
 const nav=page.getByRole('navigation',{name:'Điều hướng chính'});await expect(nav).toBeVisible({timeout:30000});
 await page.waitForLoadState('networkidle');
 await expect(page.getByText(/^Lỗi:/)).toHaveCount(0);
 const links=await nav.locator('a').evaluateAll(a=>a.map(x=>({href:x.getAttribute('href'),text:x.textContent})));
 for(const link of links){await nav.locator(`a[href="${link.href}"]`).click();await expect(page).toHaveURL(new RegExp(link.href==='/'?'/$':link.href+'$'));await expect(page.locator('h1').first()).toBeVisible();await page.waitForLoadState('networkidle');await expect(page.getByText(/^Lỗi:/)).toHaveCount(0);}
 if(username==='hr1'){await nav.locator('a[href="/attendance"]').click();await page.getByLabel('Cách xem chấm công').selectOption('period');const response=page.waitForResponse(r=>r.url().includes('/api/attendance?')&&r.url().includes('period=2026-08'));await page.locator('#attendance-month').fill('2026-08');const r=await response;assert.equal(r.status(),200);assert.ok((await r.json()).total>0);}
 if(['acc1','ceo1'].includes(username)){await nav.locator('a[href="/payroll"]').click();await expect(page.getByRole('button',{name:/^Kỳ 08\/2026/})).toBeVisible({timeout:30000});await expect(page.getByText(/Lập bảng lương bổ sung|Bảng lương bổ sung/)).toHaveCount(0);await expect(page.getByRole('button',{name:/· Bổ sung/})).toHaveCount(0);}
 if(username==='nv010'){await nav.locator('a[href="/payroll"]').click();await page.getByPlaceholder('Nhập 6 chữ số').fill('456786');const pwd=page.getByPlaceholder('Mật khẩu đăng nhập hiện tại');if(await pwd.isVisible())await pwd.fill('Demo@12345678');await page.getByRole('button',{name:/^(Đặt PIN và xem phiếu lương|Xem phiếu lương)$/}).click();await expect(page.getByText('Kỳ lương 07/2026',{exact:true})).toBeVisible({timeout:30000});await page.locator('input[type=month]').fill('2026-10');await expect(page.getByText('Kỳ lương 10/2026',{exact:true})).toBeVisible();await expect(page.getByText('Kỳ lương 07/2026',{exact:true})).toHaveCount(0);}
 // accountant: Policies overview lists contract types with salary/insurance/PIT and the standard days for the full base salary
 if(username==='acc1'){await nav.locator('a[href="/policies"]').click();const ov=page.getByTestId('contract-overview');await expect(ov).toBeVisible({timeout:30000});
  await expect(ov.getByTestId('contract-type')).toHaveCount(7);await expect(ov.getByText('HĐLĐ không xác định thời hạn')).toBeVisible();await expect(ov.getByText(/BHXH 8%/).first()).toBeVisible();
  await expect(page.getByTestId('standard-days')).toContainText(/Văn phòng: \d+ ngày/);await page.screenshot({path:path.join(out,'acc1_policies_overview.png'),fullPage:true});}
 // HR: contract alerts card (30 days before / after expiry); HR sees leave requests but has no approve buttons
 if(username==='hr1'){await nav.locator('a[href="/contracts"]').click();await expect(page.getByText(/^Cảnh báo hợp đồng \(\d+\)$/)).toBeVisible({timeout:30000});
  await page.screenshot({path:path.join(out,'hr1_contract_alerts.png'),fullPage:true});
  await nav.locator('a[href="/leave"]').click();await page.waitForLoadState('networkidle');await expect(page.getByRole('button',{name:'Duyệt',exact:true})).toHaveCount(0);}
 // foreman: OT assignment for production workers of the workshop
 if(username==='fm1'){await nav.locator('a[href="/leave"]').click();await expect(page.getByText('Phân công tăng ca',{exact:true})).toBeVisible({timeout:30000});
  await expect(page.getByLabel('Lệnh sản xuất',{exact:true})).toBeVisible();await expect(page.locator('label:has(input[type=checkbox])').filter({hasText:/^SX\d+/}).first()).toBeVisible();
  await expect(page.locator('label:has(input[type=checkbox])').filter({hasText:/^NV\d+/})).toHaveCount(0);
  await expect(page.getByText('Ủy quyền duyệt đơn khi vắng mặt')).toBeVisible();await page.screenshot({path:path.join(out,'fm1_ot_assignment.png'),fullPage:true});}
 // refused operations, called from the logged-in browser session (API must answer 403).
 const denied={admin:[['GET','/api/employees'],['GET','/api/payroll/runs'],['GET','/api/attendance']],ceo1:[['POST','/api/payroll/runs',{year:2026,month:11}],['GET','/api/accounts']],cfo1:[['POST','/api/contracts',{}]],
  hr1:[['POST','/api/payroll/adjustments',{employee_code:'NV010',year:2027,month:1,kind:'bonus',amount:1}],['GET','/api/payroll/runs'],['GET','/api/accounts']],hr2:[['POST','/api/payroll/runs',{year:2026,month:11}],['POST','/api/leave/1/decision',{approve:true}],['POST','/api/leave/delegations',{}]],
  acc1:[['POST','/api/contracts',{}],['POST','/api/attendance/periods/open',{}],['GET','/api/accounts']],acc2:[['POST','/api/attendance/adjustments/1/decision',{approve:true}]],
  head1:[['POST','/api/payroll/runs/1/decision',{approve:true}],['GET','/api/payroll/runs']],head2:[['POST','/api/shifts/rotation',{start:'2027-01-04',days:7}]],head3:[['GET','/api/contracts']],head4:[['POST','/api/policies/config',{}]],
  fm1:[['GET','/api/payroll/runs'],['POST','/api/contracts',{}]],fm2:[['GET','/api/accounts']],nv010:[['GET','/api/employees'],['GET','/api/payroll/runs'],['GET','/api/reports/overview']],sx010:[['GET','/api/reports/overview'],['POST','/api/payroll/adjustments',{}]]}[username]??[];
 for(const [method,url,body] of denied){const st=await page.evaluate(async([method,url,body])=>(await fetch(url,{method,headers:{'content-type':'application/json',authorization:'Bearer '+localStorage.getItem('hr_token')},body:body?JSON.stringify(body):undefined})).status,[method,url,body]);assert.equal(st,403,`${username} ${method} ${url} -> ${st}`);}
 if(['acc1','ceo1','hr1'].includes(username)){await nav.locator('a[href="/"]').first().click();const resp=page.waitForResponse(r=>r.url().includes('/api/reports/overview?year=2026&month=10'));await page.getByLabel('Kỳ báo cáo').fill('2026-10');const r=await resp;assert.equal(r.status(),200);await expect(page.getByText('Số liệu kỳ 10/2026')).toBeVisible();}
 assert.deepEqual(errors,[]);
 }catch(e){status='FAIL';detail=String(e.message);await page.screenshot({path:path.join(out,username+'.png'),fullPage:true}).catch(()=>{});}
 finally{results.push({username,status,detail});console.log(`${status} | UI ${username} ${detail}`);await context.close();}
 }
}finally{await browser?.close();server.closeAllConnections();await new Promise(ok=>server.close(ok));await fs.writeFile(path.join(out,'results.json'),JSON.stringify(results,null,2));}
process.exit(results.length===accounts.length&&results.every(r=>r.status==='PASS')?0:1);

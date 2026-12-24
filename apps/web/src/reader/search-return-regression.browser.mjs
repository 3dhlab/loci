import { startReaderFixture, routeReaderDevelopmentApi } from './readerFixtureServer.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { resolve } from 'node:path'
const fixture = process.env.READER_TEST_ORIGIN ? null : await startReaderFixture()
const readerOrigin = process.env.READER_TEST_ORIGIN || fixture.origin
const artifactRoot = process.env.READER_TEST_ARTIFACTS || resolve('test-results/approved-reader')
const { mkdirSync } = await import('node:fs')
mkdirSync(artifactRoot, { recursive: true })
const browser=await chromium.launch({headless:true})
const page=await browser.newPage({viewport:{width:1280,height:800},reducedMotion:'reduce'})
const apiRedirects = await routeReaderDevelopmentApi(page, readerOrigin)
const requests=[]
try {
 await page.route('**/api/v1/public/projects',r=>r.fulfill({json:[{id:'synthetic-project',name:'Synthetic Collection'}]}))
 await page.route('**/api/v1/public/stats',r=>r.fulfill({json:{open_now_count:0,in_preparation_count:0}}))
 // The debounced search box can request suggestions after the results have rendered.
 await page.route('**/api/v1/public/search/suggest?*', route => {
  const query = new URL(route.request().url()).searchParams.get('q') || ''
  return route.fulfill({json: {query, results: []}})
 })
 await page.route('**/api/v1/public/objects/page*',r=>r.fulfill({json:{items:[],page:1,total:0,total_pages:0,page_size:3}}))
 await page.route('**/api/v1/public/search/segments',r=>{
  const body=r.request().postDataJSON(); requests.push(body)
  return r.fulfill({json:{results:Array.from({length:5},(_,i)=>({segment_id:`synthetic-${i}`,video_id:'synthetic-video-a',object_name:'Synthetic Vessel',video_title:'Generated recording filename',project_name:'Synthetic Collection',start_ms:2000,end_ms:4000,text:`Synthetic matched passage ${i+1}`,lexical_match:true,semantic_score:.8,scene_description:'Generated visual description',evidence_url:'/evidence/objects/synthetic-object?studio=1&t=2000',thumbnail_url:'/fixtures/synthetic-poster.png'})),page:body.page,total_results:15,total_pages:3,page_size:5}})
 })
 await page.goto(`${readerOrigin}/public?q=synthetic&project_id=synthetic-project&search_page=2`)
 await page.locator('.public-library-search-row').first().waitFor()
 assert.equal(requests.at(-1).page,2)
 assert.equal(requests.at(-1).project_id,'synthetic-project')
 const initialCard=await page.locator('.public-library-search-row').first().boundingBox()
 assert.ok(initialCard.height<=230,'Collapsed desktop results must remain compact enough to compare moments')
 const initialAction=await page.getByRole('button',{name:'Open evidence at 00:02',exact:true}).first().boundingBox()
 assert.ok(initialAction.y+initialAction.height<=800,'First desktop result action must appear in the initial viewport')
 assert.equal(await page.getByText('Generated visual description',{exact:true}).first().isVisible(),false)
 await page.locator('.reader-match-details summary').first().click()
 assert.equal(await page.getByText('Generated visual description',{exact:true}).first().isVisible(),true)
 await page.screenshot({path:resolve(artifactRoot,'search-desktop.png'),fullPage:true})
 const open = page.getByRole('button', { name: 'Open evidence at 00:02', exact: true }).first()
 // Chromium may adjust the scroll anchor between scrollTo and the actual
 // click. Measure the departure independently, before the app saves history.
 await open.evaluate(button => {
   window.scrollTo({ top: 350, behavior: 'instant' })
   button.addEventListener('click', () => { window.departureY = window.scrollY }, { capture: true, once: true })
 })
 await open.click()
 const scroll = await page.evaluate(() => window.departureY)
 assert.ok(scroll > 0, 'Leave from a scrolled result, away from the page top')
 await page.locator('.reader-selection:visible').first().waitFor()
 // Simulate results arriving before their final layout is tall enough.
 const compact = await page.addStyleTag({ content: '#public-main-content { max-height: 60vh; overflow: hidden }' })
 await page.getByRole('link',{name:/Collection$/,exact:false}).click()
 await page.locator('.public-library-search-row').first().waitFor()
 assert.ok(page.url().includes('search_page=2'))
 assert.equal(requests.at(-1).page,2)
 assert.equal(requests.at(-1).query,'synthetic')
 await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
 assert.equal(await page.evaluate(() => history.state.readerScrollY), scroll)
 assert.ok(await page.evaluate(y => document.documentElement.scrollHeight - innerHeight < y, scroll))
 await compact.evaluate(style => style.remove())
 await page.waitForFunction(y=>Math.abs(scrollY-y)<3,scroll)
 await page.setViewportSize({width:390,height:844})
 await page.goto(`${readerOrigin}/public?q=synthetic&project_id=synthetic-project&search_page=2`)
 await page.locator('.public-library-search-row').first().waitFor()
 const mobileAction=await page.getByRole('button',{name:'Open evidence at 00:02',exact:true}).first().boundingBox()
 assert.ok(mobileAction.y+mobileAction.height<=844,'First phone result action must appear beside its quotation in the initial viewport')
 await page.screenshot({path:resolve(artifactRoot,'search-mobile.png'),fullPage:true})
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
 console.log('PASS: nonempty search hierarchy, disclosed scene details, API query/filter/page, evidence navigation, return page and scroll, mobile reflow')
if(process.env.READER_EXPECT_DEV_API==='1')assert.ok(apiRedirects.some(request=>request.url.includes('/evidence/objects/')),'default development API evidence is covered during the Search return journey')
} finally {
 try {
  await page.unrouteAll({behavior:'wait'})
 } finally {
  await browser.close()
  await fixture?.close()
 }
}

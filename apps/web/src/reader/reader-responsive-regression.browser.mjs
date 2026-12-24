import { chromium } from 'playwright'
import { startReaderFixture, routeReaderDevelopmentApi } from './readerFixtureServer.mjs'
import { resolve } from 'node:path'
import { mkdirSync } from 'node:fs'
const fixture=process.env.READER_TEST_ORIGIN?null:await startReaderFixture()
const readerOrigin=process.env.READER_TEST_ORIGIN||fixture.origin
const artifactRoot=resolve(process.env.READER_TEST_ARTIFACTS||'test-results/reader-layout')
mkdirSync(artifactRoot,{recursive:true})
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
const browser=await chromium.launch({headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--ignore-gpu-blocklist']})
const context=await browser.newContext({reducedMotion:'reduce'})
const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(String(e)))
const apiRedirects = await routeReaderDevelopmentApi(page, readerOrigin)
const url=`${readerOrigin}/evidence/objects/synthetic-object?studio=1&annotation=synthetic-annotation-01`
const geometry=[]
try {
// Low-resource desktops load automatically; actual phones retain explicit entry.
for(const testCase of [
 {name:'desktop-low-memory',width:1280,height:800,memory:4,touch:false,auto:true},
 {name:'narrow-desktop',width:660,height:800,memory:4,touch:false,auto:true},
 {name:'phone',width:390,height:844,memory:8,touch:true,auto:false},
 {name:'phone-landscape',width:844,height:390,memory:8,touch:true,auto:false},
]){
 const isolated=await browser.newContext({viewport:{width:testCase.width,height:testCase.height},hasTouch:testCase.touch,isMobile:testCase.touch,reducedMotion:'reduce'})
 await isolated.addInitScript(memory=>Object.defineProperty(navigator,'deviceMemory',{configurable:true,value:memory}),testCase.memory)
 const checkPage=await isolated.newPage();await routeReaderDevelopmentApi(checkPage,readerOrigin)
 const modelRequests=[];checkPage.on('request',r=>{if(r.url().includes('synthetic-cube.glb'))modelRequests.push(r.url())})
 await checkPage.goto(url);await checkPage.locator('.reader-inline-passage strong').waitFor()
 if(testCase.auto){await checkPage.locator('canvas').waitFor();await checkPage.waitForFunction(()=>!document.querySelector('.model-canvas-loading-overlay.active'));assert.ok(modelRequests.length>0,testCase.name+' automatically requests 3D');assert.equal(await checkPage.getByRole('button',{name:'Load 3D model',exact:true}).count(),0)}
 else {const load=checkPage.getByRole('button',{name:'Load 3D model',exact:true});await load.waitFor();await checkPage.waitForTimeout(300);assert.equal(modelRequests.length,0,testCase.name+' avoids initial model transfer');const colors=await load.evaluate(n=>({background:getComputedStyle(n).backgroundColor,ink:getComputedStyle(n).color}));assert.equal(colors.background,'rgb(31, 91, 255)');assert.equal(colors.ink,'rgb(255, 255, 255)');await load.click();await checkPage.locator('canvas').waitFor();await checkPage.waitForFunction(()=>!document.querySelector('.model-canvas-loading-overlay.active'));assert.ok(modelRequests.length>0)}
 await isolated.close()
}
await page.goto(`${readerOrigin}/evidence/objects/synthetic-object?studio=1`);await page.locator('.reader-inline-passage').getByText('No passage selected',{exact:true}).waitFor();
assert.equal(await page.locator('.reader-reminder').count(),0,'empty selection has no reminder')
await page.waitForFunction(()=>document.querySelector('video track'))
await page.evaluate(()=>{const track=document.querySelector('video track');track.src=URL.createObjectURL(new Blob(['invalid caption fixture'],{type:'text/vtt'}));track.track.mode='showing'})
await page.waitForFunction(()=>document.querySelector('video track').readyState===3)
await page.locator('.reader-caption-status').filter({hasText:'Captions could not load.'}).waitFor();await page.getByRole('button',{name:'Open transcript',exact:true}).click();await page.waitForFunction(()=>document.activeElement.closest('.studio-transcript'))
for(const [width,height] of [[1280,800],[390,844],[844,390],[667,375]]){
 await page.setViewportSize({width,height});await page.goto(url);await page.locator('.reader-inline-passage strong').waitFor();await page.waitForTimeout(1000);if(width===1280) {await page.locator('canvas').waitFor();await page.waitForFunction(()=>!document.querySelector('.model-canvas-loading-overlay.active'))}
 await page.screenshot({path:resolve(artifactRoot,`initial-${width}x${height}.png`)})
 if(width===1280){await page.getByRole('button',{name:'Toggle captions',exact:true}).click();await page.waitForFunction(()=>document.querySelector('video').textTracks[0]?.cues?.length>0);const parsed=await page.evaluate(()=>Array.from(document.querySelector('video').textTracks[0].cues).map(c=>({start:c.startTime,end:c.endTime,text:c.getCueAsHTML().textContent})));const expected=await page.evaluate(async()=>{const data=await(await fetch('/api/v1/public/evidence/objects/synthetic-object')).json();return data.transcript.segments.map(s=>({start:Math.floor(s.start_ms)/1000,end:Math.floor(s.end_ms)/1000,text:s.text.trim()}))});assert.deepEqual(parsed,expected,'native captions preserve every published cue and millisecond range');await page.getByRole('button',{name:'Toggle captions',exact:true}).click()}

 const boxes=await page.evaluate(()=>Object.fromEntries(['.studio-chrome','.studio-video-surface','.studio-object-surface','.reader-playback','.reader-inline-passage'].map(s=>{const r=document.querySelector(s).getBoundingClientRect();return [s,{x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom}]})))
 geometry.push({width,height,boxes});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow')
 if(width===1280)assert.ok(Math.abs(boxes['.studio-object-surface'].bottom-boxes['.reader-playback'].bottom)<=1,'desktop model bottom aligns with recording controls without video distortion')
 assert.equal(await page.locator('.reader-reminder').count(),0,'initial reminder absent')
 assert.equal(await page.locator('.reader-attribution,.reader-playhead').count(),0,'duplicate attribution and playhead-status text removed')
 if(width===1280){const bounds=await page.locator('.reader-inline-passage .reader-actions button').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().top));assert.ok(Math.max(...bounds)-Math.min(...bounds)<2,'desktop passage actions share one line');const rect=await page.locator('.reader-enlarge-model').boundingBox();assert.ok(Math.abs(rect.x-boxes['.studio-object-surface'].x-10)<2);assert.ok(Math.abs(rect.y+rect.height-boxes['.studio-object-surface'].bottom+10)<2,'3D fullscreen sits inside bottom-left');assert.equal(await page.locator('.reader-enlarge-model svg').count(),1);assert.equal(await page.locator('.reader-enlarge-model').innerText(),'')}
 assert.ok(Math.abs(boxes['.reader-inline-passage'].x-Math.min(boxes['.studio-object-surface'].x,boxes['.studio-video-surface'].x))<2,'passage starts at media edge')
 assert.ok(boxes['.reader-inline-passage'].width>=boxes['.studio-video-surface'].width,'shared full width')
 assert.ok(boxes['.reader-inline-passage'].y>=Math.max(boxes['.studio-object-surface'].bottom,boxes['.reader-playback'].bottom),'passage below both media')
 for(const button of await page.locator('.reader-playback>button').all()){const r=await button.boundingBox();assert.ok(r.width>=44 && r.height>=44);assert.equal(await button.locator('svg').count(),1);assert.ok(await button.getAttribute('aria-label'))}
 const seek=page.getByRole('slider',{name:'Seek recording',exact:true});const before=Number(await seek.inputValue());await seek.focus();await seek.press('ArrowRight');assert.equal(Number(await seek.inputValue()),before+1000,'one second arrow seek');assert.ok(await seek.getAttribute('aria-valuetext'));assert.equal(await seek.getAttribute('step'),'1000');const mute=page.getByRole('button',{name:'Mute',exact:true});await mute.click();assert.equal(await page.getByRole('button',{name:'Unmute',exact:true}).getAttribute('aria-pressed'),'true');await page.getByRole('button',{name:'Unmute',exact:true}).click()
 if(width===390){if(await page.getByRole('button',{name:'Load 3D model',exact:true}).count())await page.getByRole('button',{name:'Load 3D model',exact:true}).click();await page.locator('canvas').waitFor();await page.waitForFunction(()=>!document.querySelector('.model-canvas-loading-overlay.active'));await page.screenshot({path:resolve(artifactRoot,'expanded-390x844.png')})}
 await page.evaluate(()=>scrollTo(0,document.querySelector('.reader-inline-passage').getBoundingClientRect().bottom+scrollY+20));await page.locator('.reader-reminder').waitFor();await page.screenshot({path:resolve(artifactRoot,`reminder-${width}x${height}.png`)})
 await page.locator('.reader-reminder button').click();await page.waitForFunction(()=>!document.querySelector('.reader-reminder'));await page.keyboard.press('Escape');await page.evaluate(()=>scrollTo(0,0));await page.waitForFunction(()=>!document.querySelector('.reader-reminder'))

}
await page.locator('.reader-inline-passage .reader-read').click();await page.getByRole('dialog',{name:'Full recorded passage'}).waitFor();
await page.screenshot({path:resolve(artifactRoot,'reader-667x375.png')});assert.ok(await page.locator('.reader-passage[open] blockquote').evaluate(n=>getComputedStyle(n).overflowY==='visible'),'one dialog scroll flow');const full=await page.locator('.reader-passage[open] blockquote').innerText();assert.ok(full.startsWith('Synthetic segment one'));assert.equal(full,await page.locator('.reader-inline-passage .reader-passage-preview').innerText(),'dialog preserves the complete selected text')
await page.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:value=>{window.copiedValue=value;return Promise.resolve()}}})})
const actions = page.locator('.reader-actions')
const action = name => actions.getByRole('button', {name, exact: true})
const popup = page.getByRole('dialog', {name: 'Cite passage'})
const closePopup = async () => {
  await page.keyboard.press('Escape')
  await popup.waitFor({state:'detached'})
  assert(await action('Cite').evaluate(n=>n===document.activeElement))
}
assert.equal(await actions.count(),1)
assert.deepEqual(await actions.locator('button').allInnerTexts(),['Transcript','Copy link','Cite'])
await action('Copy link').click()
const link = new URL(await page.evaluate(()=>window.copiedValue))
assert.equal(link.searchParams.get('clip'),'synthetic-clip-a')
assert.equal(link.searchParams.get('annotation_context'),'synthetic-annotation-01')
await action('Cite').click()
await popup.waitFor()
const format = popup.getByRole('radio', {name:'APA 7'})
await format.focus()
await page.keyboard.press('ArrowRight')
assert(await popup.getByRole('radio',{name:'Chicago'}).isChecked())
await popup.getByRole('button',{name:'Copy citation',exact:true}).click()
const value=await page.evaluate(()=>window.copiedValue)
assert(value.includes(link.href) && value.includes('First linked window'))
assert(!value.includes(full) && !value.includes('Synthetic segment one'))
await closePopup()
assert(await page.locator('.reader-passage:modal').isVisible())
await page.evaluate(()=>{navigator.clipboard.writeText=()=>Promise.reject(new Error('denied'))})
async function verifyManualCopy() {
  await action('Copy link').click()
  const manual=page.locator('.reader-copy-status textarea')
  await manual.waitFor()
  assert(await manual.evaluate(n=>n===document.activeElement && n.selectionStart===0 && n.selectionEnd===n.value.length))
  assert.equal(await manual.inputValue(),link.href)
  await action('Cite').click()
  await popup.getByRole('button',{name:'Copy citation',exact:true}).click()
  await popup.getByText('Copy the selected text manually.').waitFor()
  const field=popup.locator('textarea')
  assert(await field.evaluate(n=>n===document.activeElement && n.selectionStart===0 && n.selectionEnd===n.value.length))
  assert.equal(await field.inputValue(), value)
  assert(!(await field.inputValue()).includes(full))
  await closePopup()
}
await verifyManualCopy()
await page.keyboard.press('Escape')
await page.locator('.reader-passage:modal').waitFor({state:'detached'})
assert.ok(await page.locator('.reader-inline-passage .reader-read').evaluate(n=>n===document.activeElement))
await verifyManualCopy()
assert.equal(await page.locator('.reader-passage:not([open]) textarea').count(),0)
if(await page.getByRole('button',{name:'Load 3D model',exact:true}).count()) await page.getByRole('button',{name:'Load 3D model',exact:true}).click();await page.locator('canvas').waitFor();await page.waitForFunction(()=>!document.querySelector('.model-canvas-loading-overlay.active'));await page.screenshot({path:resolve(artifactRoot,'loaded-667x375.png')});const canvas=await page.locator('canvas').elementHandle();await page.getByRole('button',{name:'Enlarge 3D',exact:true}).click();assert.ok(await canvas.evaluate(n=>n===document.querySelector('canvas')));assert.equal(await page.locator('canvas').count(),1);await page.locator('.reader-model-dialog:modal').getByRole('button',{name:/^Read full passage$/}).click();await page.keyboard.press('Escape');assert.equal(await page.locator('.reader-model-dialog:modal').count(),1);assert.equal(await page.locator('.reader-passage:modal').count(),0);await page.setViewportSize({width:390,height:844});assert.ok(await canvas.evaluate(n=>n===document.querySelector('canvas')));await page.waitForFunction(()=>!document.querySelector('.model-canvas-loading-overlay.active'));await page.screenshot({path:resolve(artifactRoot,'enlarged-390x844.png')});await page.keyboard.press('Escape');assert.ok(await canvas.evaluate(n=>n===document.querySelector('canvas')));assert.ok(await page.getByRole('button',{name:'Enlarge 3D',exact:true}).evaluate(n=>n===document.activeElement));
await page.getByRole('button',{name:'Enlarge 3D',exact:true}).click();await page.locator('.reader-model-dialog:modal .reader-read').click();await page.screenshot({path:resolve(artifactRoot,'nested-reader.png')});await page.locator('.reader-passage[open]').getByRole('button',{name:'Transcript',exact:true}).click();await page.waitForFunction(()=>!document.querySelector('dialog:modal') && document.activeElement.closest('.studio-transcript'));assert.ok(await canvas.evaluate(n=>n===document.querySelector('canvas')));assert.ok(await page.evaluate(()=>document.activeElement.tagName==='BUTTON' && document.activeElement.tabIndex===0),'Transcript destination stays in keyboard order');await page.keyboard.press('Shift+Tab');await page.keyboard.press('Tab');assert.ok(await page.evaluate(()=>document.activeElement.matches('.studio-transcript-line')),'Tab returns to the source line')
await page.setViewportSize({width:1280,height:800});await page.evaluate(()=>scrollTo(0,0));
await page.locator('.reader-menu>summary').click();await page.getByRole('radio',{name:'Focus',exact:true}).click();assert.equal(await page.locator('main.reader-surface').getAttribute('data-studio-view'),'focus');await page.getByRole('radio',{name:'Console',exact:true}).click();await page.locator('.reader-menu>summary').click();assert.equal(await actions.count(),1);assert(await action('Cite').isVisible())
await page.locator('.reader-inline-passage').getByRole('button',{name:'Pin',exact:true}).click()
const stable=await page.locator('.reader-inline-passage .reader-passage-preview').innerText();await page.getByRole('button',{name:'Play',exact:true}).click();await page.waitForFunction(()=>document.querySelector('video').currentTime>6.3);assert.equal(await page.locator('.reader-inline-passage .reader-passage-preview').innerText(),stable);await page.getByRole('button',{name:'Pause',exact:true}).click();
await page.locator('.reader-inline-passage .reader-read').click();const choices=page.locator('.reader-passage[open] select');await choices.selectOption({index:1});await page.waitForFunction(()=>document.querySelector('.reader-passage[open] blockquote').textContent.includes('Synthetic segment two'));await page.evaluate(()=>{navigator.clipboard.writeText=()=>new Promise(resolve=>{window.finishCopy=resolve})});await page.locator('.reader-passage[open]').getByRole('button',{name:'Copy link',exact:true}).click();await choices.selectOption({index:0});await page.waitForFunction(()=>document.querySelector('.reader-passage[open] blockquote').textContent.startsWith('Synthetic segment one'));await page.evaluate(()=>window.finishCopy());assert.equal(await page.locator('.reader-passage[open] [role=status]').count(),0,'old copy response is invalidated');await page.evaluate(()=>{navigator.clipboard.writeText=value=>{window.copiedValue=value;return Promise.resolve()}});await page.locator('.reader-passage[open]').getByRole('button',{name:'Copy link',exact:true}).click();await page.locator('.reader-passage[open]').getByText('Link copied.',{exact:true}).waitFor();await page.keyboard.press('Escape');
await page.getByRole('button',{name:'Enlarge video',exact:true}).click();await page.waitForFunction(()=>document.fullscreenElement?.tagName==='VIDEO');assert.ok(await page.locator('video').evaluate(n=>n.controls));await page.evaluate(()=>document.exitFullscreen());await page.waitForFunction(()=>!document.fullscreenElement);await page.waitForFunction(()=>!document.querySelector('video').controls);
await page.locator('.reader-inline-passage .reader-read').click();await page.locator('.reader-passage[open]').getByRole('button',{name:'Transcript',exact:true}).click();
// A passage jump must keep the same cue visible while playback can advance.
const focusedCue = await page.waitForFunction(() => {
  const target = document.activeElement
  if (document.querySelector('.reader-passage[open]') ||
      !target?.matches('.studio-transcript .studio-transcript-line')) return false
  const rect = target.getBoundingClientRect()
  const list = target.closest('.studio-transcript-list').getBoundingClientRect()
  return rect.top >= Math.max(0, list.top) && rect.bottom <= Math.min(innerHeight, list.bottom) ? target : false
}, null, { timeout: 5000 })
await page.screenshot({path:resolve(artifactRoot,'transcript-1280x800.png')})
assert.ok(await focusedCue.evaluate(target => {
  const rect = target.getBoundingClientRect()
  const list = target.closest('.studio-transcript-list')?.getBoundingClientRect()
  return document.activeElement === target && list && rect.top >= Math.max(0, list.top) &&
    rect.bottom <= Math.min(innerHeight, list.bottom)
}), 'Transcript keeps the chosen cue focused and visible after the dialog closes')
await focusedCue.dispose()
await page.locator('.reader-inline-passage').getByRole('button',{name:'Unpin',exact:true}).click();await page.locator('.reader-inline-passage').getByRole('button',{name:'Pin',exact:true}).waitFor();assert.deepEqual(errors,[]);console.log('PASS: four default viewport geometries, no overflow, expanded model clearance, complete reader, clipboard success/denial and stale response invalidation, related passage selection, real playback retention, native video fullscreen controls, exact Canvas identity across modal/rotation and focus restoration, unpin, zero runtime errors')
if(process.env.READER_EXPECT_DEV_API==='1')assert.ok(apiRedirects.some(request=>request.url.includes('/evidence/objects/')),'default development API reaches the controlled evidence fixture')
} finally {writeFileSync(resolve(artifactRoot,'geometry.json'),JSON.stringify(geometry,null,2));await browser.close();await fixture?.close()}

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import binary from '@sparticuz/chromium';
import { homedir } from 'node:os';
import { resolve } from 'node:path';

const source = fileURLToPath(new URL('../../plugins/compute-jobs', import.meta.url));
const modules = process.env.ROAM_MODULES || resolve(homedir(), '.local/share/pi/install/current/node_modules');
test('Compute Jobs: scoped machine picker, logs, stop and rerun editor', async () => {
  const { outputFiles } = await build({ stdin: {resolveDir:source, loader:'tsx', contents:`
    import {createRoot} from 'react-dom/client'; import './web.tsx';
    createRoot(document.getElementById('root')).render(<window.Panel session="test"/>);`},
    jsx:'automatic', bundle:true, nodePaths:[modules],write:false,outdir:'out',loader:{'.css':'local-css'},plugins:[{name:'mock', setup(b){
      b.onResolve({filter:/^(@earendil-works\/pi-roam|\.\/(contract|plugin)\.ts)/}, args=>({path:'host',namespace:'host'}));
      b.onLoad({filter:/.*/,namespace:'host'},()=>({contents:`
        export const jobs={id:x=>x},messages={message:x=>x},Translations={},command=()=>{},TerminalIcon=()=>{},Jobs={},SessionParts={},useCommand=()=>{};
        export const defineFacet=fn=>fn({}, {contribute:()=>{}}), plugin=()=>({sidePart:()=>{}}),sidePart=part=>window.Panel=part.component;
        export const useSessionSide=()=>undefined,useRegistry=()=>[];
        export const BACKGROUND_CONTEXT={},withAbortSignal=x=>x;
        window.rows=[];
        const plain={list:async()=>window.rows,start:async spec=>{window.rows=[{id:'foo',spec,started:Date.now(),ended:0,status:'running',log:'output',code:null,notification:'off'}];return 'foo'},stop:async()=>{window.rows=[{...window.rows[0],ended:Date.now(),status:'stopped'}]}};
        export const useAction=()=>({run:async fn=>({kind:'done',value:await fn({})})});
        export const useHeld=()=>({kind:'ready',held:{plain}});
        export const useMachines=()=>({kind:'ready',rows:['local','remote','forbidden'].map(machine=>({machine,name:machine,access:machine==='forbidden'?'none':'use'}))});
      `}));
    }}] });
  const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args});
  try {
    const page=await browser.newPage({locale:'ru-RU',viewport:{width:310,height:810}});
    page.setDefaultTimeout(4000);
    await page.setContent('<html lang="ru"><body><div id="root"></div></body></html>');
    await page.addStyleTag({content:outputFiles.find(x=>x.path.endsWith('.css')).text});
    await page.addScriptTag({content:outputFiles.find(x=>x.path.endsWith('.js')).text});
    await page.getByText('+ Задание').click();
    assert.equal(await page.locator('form option').count(),2);
    await page.locator('form select').selectOption('remote');
    await page.locator('textarea').fill('echo ok');
    await page.getByText('Запустить в фоне').click();
    await page.getByText('output',{exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.rows[0].spec),{machine:'remote',command:'echo ok',folder:'',name:'',notify:false});
    page.on('dialog',d=>d.accept());
    await page.getByText('Остановить',{exact:true}).click();
    await page.getByText('Повторить…').click();
    assert.equal(await page.locator('textarea').inputValue(),'echo ok');
    assert.equal(await page.evaluate(()=>document.querySelector('section').scrollWidth<=document.querySelector('section').clientWidth),true);
  } finally {await browser.close()}
});

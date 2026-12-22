import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import binary from '@sparticuz/chromium';
import { homedir } from 'node:os';
import { resolve } from 'node:path';

const source = fileURLToPath(new URL('../../plugins/host-load', import.meta.url));
const modules = process.env.ROAM_MODULES || resolve(homedir(), '.local/share/pi/install/current/node_modules');
test('Host load pane: sample only usable machines and render the graph', async () => {
  const { outputFiles } = await build({ stdin: {resolveDir:source, loader:'tsx', contents:`
    import {createRoot} from 'react-dom/client'; import './web.tsx';
    createRoot(document.getElementById('root')).render(<window.Panel session="test"/>);`},
    jsx:'automatic', bundle:true, nodePaths:[modules],write:false,outdir:'out',loader:{'.css':'local-css'},plugins:[{name:'mock', setup(b){
      b.onResolve({filter:/^(@earendil-works\/pi-roam|\.\/(contract|plugin)\.ts)/}, args=>({path:'host',namespace:'host'}));
      b.onLoad({filter:/.*/,namespace:'host'},()=>({contents:`
        export const hostLoad={id:x=>x},messages={message:x=>x},Translations={},command=()=>{},MonitoringIcon=()=>{},Monitor={},SessionParts={},useCommand=()=>{};
        export const defineFacet=fn=>fn({}, {contribute:()=>{}}), plugin=()=>({sidePart:()=>{}}),sidePart=part=>window.Panel=part.component;
        export const BACKGROUND_CONTEXT={},withAbortSignal=x=>x;
        window.calls=[];
        const sample=async ({machine})=>{window.calls.push(machine);return machine==='remote'?{kind:'offline'}:{kind:'sample',at:Date.now(),cpu:65,ram:{used:1e9,total:2e9},cores:4,system:'Linux',gpus:[{index:0,cpu:97,memory:null}],load:[0,1,2],disk:null}};
        export const useHeld=()=>({kind:'ready',held:{plain:{sample}}});
        export const useMachines=()=>({kind:'ready',rows:['local','remote','forbidden'].map(machine=>({machine,name:machine,access:machine==='forbidden'?'none':'use'}))});
      `}));
    }}] });
  const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args});
  try {
    const page=await browser.newPage({locale:'ru-RU',viewport:{width:300,height:700}});
    page.setDefaultTimeout(4000);
    await page.setContent('<html lang="ru"><body><div id="root"></div></body></html>');
    await page.addStyleTag({content:outputFiles.find(x=>x.path.endsWith('.css')).text});
    await page.addScriptTag({content:outputFiles.find(x=>x.path.endsWith('.js')).text});
    await page.getByText('Нет связи').waitFor();
    assert.deepEqual(await page.evaluate(()=>window.calls), ['local','remote']);
    await page.getByText('97%').waitFor();
    await page.getByText('Обновить').click();
    await page.locator('svg').waitFor();
    assert.equal(await page.evaluate(()=>document.querySelector('section').scrollWidth<=document.querySelector('section').clientWidth),true);
  } finally {await browser.close()}
});

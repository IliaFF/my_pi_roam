// Run with Node 26 and npm ci in tests/browser; uses the installed Roam React and Base UI.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import binary from '@sparticuz/chromium';

const source = process.env.FOLD_ROOT || fileURLToPath(new URL('../../plugins/context-fold', import.meta.url));
const modules = process.env.ROAM_MODULES || resolve(homedir(), '.local/share/pi/install/current/node_modules');
const fixture = `
import React, { useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { ContextMenu } from '@base-ui/react/context-menu';
import { useCacheGuard } from './guard.ts';
import { stageSeed, receiveSeed } from './handoff-draft.ts';
window.stageSeed = stageSeed;
window.receiveSeed = receiveSeed;
window.sent = [];
function Composer({name}) {
  const ref = useRef(null);
  useCacheGuard(ref, name);
  const send = route => () => window.sent.push([name,route]);
  return <section id={name}><div data-composer="">
    <textarea data-message="" defaultValue="draft" />
    <div data-composer-chat-mode="off" />
    <ContextMenu.Root>
      <ContextMenu.Trigger render={<span />}><button data-composer-send="" onClick={send('click')}>Send</button></ContextMenu.Trigger>
      <ContextMenu.Portal><ContextMenu.Positioner><ContextMenu.Popup data-composer-send-menu="" style={{background:'white'}}>
        <ContextMenu.Item data-composer-send-as="steer" onClick={send('steer')}>Steer</ContextMenu.Item>
        <ContextMenu.Item data-composer-send-as="followUp" onClick={send('queue')}>Queue</ContextMenu.Item>
        <ContextMenu.Item data-composer-send-to="people" onClick={send('people')}>People</ContextMenu.Item>
      </ContextMenu.Popup></ContextMenu.Positioner></ContextMenu.Portal>
    </ContextMenu.Root>
  </div><div data-composer-below=""><span ref={ref}>Cache</span></div></section>;
}
createRoot(document.getElementById('root')).render(<><Composer name="one"/><Composer name="two"/></>);
`;

test('Chromium: scoped Send and portal confirmation, draft recovery after reload', async () => {
  const { outputFiles } = await build({ stdin: { contents: fixture, resolveDir: source, loader: 'tsx' },
    write: false, bundle: true, nodePaths: [modules], plugins: [{ name: 'host', setup(b) {
      b.onResolve({ filter: /^(?:@earendil-works\/pi-roam\/v1\/web|\.\/plugin\.ts)$/ }, args => ({path: args.path, namespace: 'host'}));
      b.onLoad({filter: /.*/, namespace: 'host'}, () => ({contents: `export const useKeyMatch = ({id}) => event => id === 'pi.transcript.send' && event.key === 'Enter';
        export const contextFold = {messages: () => ({message: () => ''})};`}));
    } }] });
  const browser = await chromium.launch({ executablePath: await binary.executablePath(), args: binary.args });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(4000);
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    await page.route('http://fixture.test/**', route => route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' }));
    await page.goto('http://fixture.test/');
    const load = async () => { await page.addScriptTag({ content: outputFiles[0].text }); await page.waitForSelector('#one button'); };
    await load();
    await page.click('#one button');
    await page.getByText('Keep draft').click();
    await page.waitForSelector('dialog', {state:'detached'});
    assert.equal(await page.inputValue('#one textarea'), 'draft');
    await page.click('#one button');
    await page.getByText('Send anyway').click();
    await page.waitForFunction(() => window.sent.length === 1);
    const confirms = [];
    let accept = false;
    page.on('dialog', async d => { confirms.push(d.message()); if (accept) await d.accept(); else await d.dismiss(); });
    await page.click('#two button', {button: 'right'});
    await page.getByText('Queue', {exact:true}).click();
    assert.deepEqual(confirms, ['two']);
    assert.deepEqual(await page.evaluate(() => window.sent), [['one', 'click']]);
    accept = true;
    await page.getByText('Steer', {exact:true}).click();
    await page.click('#one button', {button: 'right'});
    await page.getByText('People', {exact:true}).click();
    assert.deepEqual(confirms, ['two','two']);
    assert.deepEqual(await page.evaluate(() => window.sent), [['one','click'], ['two','steer'], ['one','people']]);
    await page.evaluate(() => window.stageSeed('new', 'private seed', 'owner'));
    await page.reload(); await load();
    assert.deepEqual(await page.evaluate(() => {
      const received = [];
      for (const person of ['other','owner','owner']) window.receiveSeed('new', text => received.push([person,text]), person)();
      return received;
    }), [['owner','private seed']]);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

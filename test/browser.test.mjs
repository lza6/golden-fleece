import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { BrowserManager } from '../server/engine/browser.mjs';

// minimal EventEmitter surface matching what browser.mjs subscribes to
function emitter(obj = {}) {
  const map = new Map();
  obj.on = (ev, fn) => { (map.get(ev) || map.set(ev, []).get(ev)).push(fn); return obj; };
  obj.emit = (ev, ...a) => { for (const fn of map.get(ev) || []) fn(...a); };
  return obj;
}

const bm = () => new BrowserManager({ profileDir: path.join(os.tmpdir(), 'gf-profile'), logger: null });

test('page crash drops the page reference and closes the dead page', () => {
  const b = bm();
  let closed = 0;
  const page = emitter({ close: async () => { closed++; } });
  b.page = page;
  b.pageSince = Date.now();
  b._watchPage(page, 'managed');
  page.emit('crash');
  assert.equal(b.page, null);
  assert.equal(closed, 1);
});

test('CDP disconnect and context close drop stale references and close the CDP connection', () => {
  const b = bm();
  const ctx1 = emitter({});
  let brClosed = 0;
  const br1 = emitter({ close: async () => { brClosed++; } });
  b.context = ctx1;
  b.browser = br1;
  b.page = emitter({});
  b.mode = 'attached';
  b._watchContext(ctx1, br1, 'attached');
  br1.emit('disconnected');
  assert.equal(b.context, null);
  assert.equal(b.browser, null);
  assert.equal(b.page, null);
  assert.equal(brClosed, 1, 'the stale CDP connection must be closed, not leaked');

  const ctx2 = emitter({});
  const br2 = emitter({ close: async () => {} });
  b.context = ctx2;
  b.browser = br2;
  b.mode = 'attached';
  b._watchContext(ctx2, br2, 'attached');
  ctx2.emit('close');
  assert.equal(b.context, null);
  assert.equal(b.browser, null);
});

test('context close in managed mode drops the context', () => {
  const b = bm();
  const ctx = emitter({});
  b.context = ctx;
  b.mode = 'managed';
  b._watchContext(ctx, null, 'managed');
  ctx.emit('close');
  assert.equal(b.context, null);
  assert.equal(b.mode, null);
});

test('recycleIfOld: a young page is kept, an old managed page is replaced', async () => {
  const b = bm();
  let closedOld = 0;
  let newPages = 0;
  const fresh = emitter({ close: async () => {} });
  const ctx = emitter({ newPage: async () => { newPages++; return fresh; } });
  const old = emitter({ close: async () => { closedOld++; } });
  b.context = ctx;
  b.page = old;
  b.mode = 'managed';
  b.pageSince = Date.now();
  assert.equal(await b.recycleIfOld(60000), null);
  assert.equal(b.page, old);
  b.pageSince = Date.now() - 120000;
  const got = await b.recycleIfOld(60000);
  assert.equal(got, fresh);
  assert.equal(b.page, fresh);
  assert.equal(newPages, 1);
  assert.equal(closedOld, 1);
});

test('recycleIfOld: attached mode reloads the user tab instead of opening a new one', async () => {
  const b = bm();
  let reloads = 0;
  let newPages = 0;
  const page = emitter({ reload: async () => { reloads++; } });
  const ctx = emitter({ newPage: async () => { newPages++; return page; } });
  b.context = ctx;
  b.page = page;
  b.mode = 'attached';
  b.pageSince = Date.now() - 120000;
  const got = await b.recycleIfOld(60000);
  assert.equal(got, page);
  assert.equal(reloads, 1);
  assert.equal(newPages, 0);
});

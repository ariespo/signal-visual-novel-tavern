import assert from 'node:assert/strict';
import test from 'node:test';
import { startTavernEntry } from '../tavern-entry.mjs';

function fixture({ shellStatus = 200, failStyles = false, frame, mode = 'fullscreen' } = {}) {
  class Element extends EventTarget {
    children = [];
    attributes = new Map();
    hidden = true;
    querySelector = () => new Element();
    querySelectorAll = () => [];
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    setAttribute(name, value) { this.attributes.set(name, value); }
    remove() { this.removed = true; }
  }

  const view = new EventTarget();
  Object.assign(view, {
    Event, CustomEvent, frameElement: frame,
    location: new URL('about:srcdoc'),
    fetch: async () => new Response('<main></main>', { status: shellStatus }),
  });
  const links = [];
  const doc = {
    defaultView: view,
    createElement(name) {
      const element = new Element();
      if (name === 'template') element.content = new Element();
      return element;
    },
    head: {
      append(link) {
        links.push(link);
        queueMicrotask(() => link.dispatchEvent(new Event(failStyles ? 'error' : 'load')));
      },
    },
  };
  const mount = Object.assign(new Element(), { ownerDocument: doc, dataset: { vnMode: mode } });
  return { mount, view, links };
}

test('reports an unavailable shell and lets the host restart the player in a fresh document', async () => {
  const { mount, view, links } = fixture({ shellStatus: 503 });
  const failures = [];
  view.addEventListener('signal-vn-startup-failed', event => failures.push(event.detail.message));
  let retries = 0;
  view.retrySignalVnStartup = () => { retries++; };

  await startTavernEntry(mount, { loadMain: () => assert.fail('Main ran without a shell') });
  assert.equal(mount.children[0].attributes.get('role'), 'alert');
  assert.match(mount.children[0].textContent, /界面加载失败/);
  assert.equal(failures.length, 1);
  assert.ok(links.every(link => link.removed));
  mount.children[1].dispatchEvent(new Event('click'));
  assert.equal(retries, 1);
});

test('lets a floor player retry a failed stylesheet with a fresh srcdoc', async () => {
  let replacement;
  const markup = '<div data-signal-vn></div>';
  const frame = {
    getAttribute(name) { return name === 'srcdoc' ? markup : null; },
    set srcdoc(value) { replacement = value; },
  };
  const { mount } = fixture({ failStyles: true, frame, mode: 'floor' });

  await startTavernEntry(mount, { loadMain: () => assert.fail('Main ran without styles') });
  assert.match(mount.children[0].textContent, /样式加载失败/);
  mount.children[1].dispatchEvent(new Event('click'));
  assert.equal(replacement, markup);
});

test('a module import that finishes after the deadline cannot announce a ready game', async () => {
  const { mount, view } = fixture();
  let finish;
  let ready = 0;
  view.addEventListener('signal-vn-ready', () => { ready++; });
  await startTavernEntry(mount, {
    timeoutMs: 30,
    loadMain: () => new Promise(resolve => { finish = resolve; }),
  });
  assert.match(mount.children[0].textContent, /超时/);
  finish();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(ready, 0);
  assert.match(mount.children[0].textContent, /超时/);
});

test('an optional media initialization failure still leaves a playable shell', async () => {
  const { mount, view } = fixture();
  mount.dataset.vnMediaBase = 'bad media address';
  let ready = 0;
  let mainLoads = 0;
  view.addEventListener('signal-vn-ready', () => { ready++; });
  await startTavernEntry(mount, { loadMain: async () => { mainLoads++; } });
  assert.equal(mainLoads, 1);
  assert.equal(ready, 1);
  assert.equal(mount.dataset.vnLoading, undefined);
});

test('a preserved iframe can finish loading after returning from browser history', async () => {
  const { mount, view } = fixture();
  const started = Promise.withResolvers();
  const main = Promise.withResolvers();
  let ready = 0;
  let failures = 0;
  view.addEventListener('signal-vn-ready', () => { ready++; });
  view.addEventListener('signal-vn-startup-failed', () => { failures++; });
  const launch = startTavernEntry(mount, {
    timeoutMs: 60,
    loadMain() {
      started.resolve();
      return main.promise;
    },
  });
  await started.promise;
  view.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: true }));
  await new Promise(resolve => setTimeout(resolve, 80));
  view.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
  main.resolve();
  await launch;

  assert.equal(ready, 1);
  assert.equal(failures, 0);
});

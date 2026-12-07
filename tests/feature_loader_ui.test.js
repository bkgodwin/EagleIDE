const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(
  path.join(__dirname, '..', 'static', 'js', 'feature-loader.js'),
  'utf8',
);

function createHarness() {
  const scripts = [];
  const documentListeners = new Map();
  const windowListeners = new Map();
  const buttons = Object.fromEntries(['networkViewBtn', 'wikiHeroNetworkBtn'].map(id => [id, { hidden: true }]));
  const accessRequests = [];
  const document = {
    querySelector(selector) {
      const match = selector.match(/data-eagle-feature-src="([^"]+)"/);
      return match ? scripts.find(script => script.dataset.eagleFeatureSrc === match[1]) || null : null;
    },
    createElement(tag) {
      assert.ok(['script','link'].includes(tag));
      const listeners = new Map();
      return {
        dataset: {},
        addEventListener(name, callback) {
          listeners.set(name, callback);
        },
        _dispatch(name) {
          listeners.get(name)?.();
        },
      };
    },
    addEventListener(name, callback) {
      documentListeners.set(name, callback);
    },
    getElementById(id) {
      return buttons[id] || null;
    },
    head: {
      appendChild(script) {
        scripts.push(script);
        queueMicrotask(() => script._dispatch('load'));
      },
    },
  };
  const window = { alert() {}, addEventListener: (name, callback) => windowListeners.set(name, callback) };
  vm.runInNewContext(source, {
    window,
    document,
    console,
    Promise,
    Map,
    Error,
    AbortSignal,
    fetch(url, options) {
      assert.equal(url, '/api/network/access');
      assert.equal(options.cache, 'no-store');
      return new Promise(resolve => accessRequests.push({
        headers: options.headers,
        respond: ok => resolve({ ok, json: async () => ({ ok }) }),
      }));
    },
    queueMicrotask,
  });
  return { window, scripts, documentListeners, windowListeners, buttons, accessRequests };
}

test('feature loader performs no entitlement requests and Packet Sim is retired', async () => {
  const { window, scripts, accessRequests } = createHarness();
  assert.equal(accessRequests.length,0);
  assert.equal(scripts.length,0);
  await assert.rejects(window.EagleFeatures.load('network'), /Unknown EagleIDE feature/);
});

test('Infra library loads in dependency order and deduplicates concurrent requests', async () => {
  const { window, scripts } = createHarness();
  await Promise.all([
    window.EagleFeatures.load('infraSim'),
    window.EagleFeatures.load('infraSim'),
  ]);

  assert.deepEqual(
    scripts.map(script => (script.src||script.href).split('?')[0]),
    [
      '/static/css/features/infra-sim.css',
      '/static/js/infra-sim.js',
    ],
  );
  assert.ok(scripts.every(script => script.dataset.loaded === 'true'));
});

test('unknown lazy features reject without adding scripts', async () => {
  const { window, scripts } = createHarness();
  await assert.rejects(window.EagleFeatures.load('missing'), /Unknown EagleIDE feature/);
  assert.equal(scripts.length, 0);
});

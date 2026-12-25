'use strict';

function createHookRuntime(ReactOverrides = {}) {
  let hookIndex = 0;
  const hooks = [];
  const pendingEffects = [];

  const React = {
    useState(initial) {
      const index = hookIndex;
      hookIndex += 1;
      if (!hooks[index]) {
        hooks[index] = {
          value: typeof initial === 'function' ? initial() : initial,
        };
      }
      const setState = (update) => {
        const current = hooks[index].value;
        hooks[index].value = typeof update === 'function' ? update(current) : update;
      };
      return [hooks[index].value, setState];
    },
    useRef(initial) {
      const index = hookIndex;
      hookIndex += 1;
      if (!hooks[index]) {
        hooks[index] = { current: initial };
      }
      return hooks[index];
    },
    useCallback(fn) {
      hookIndex += 1;
      return fn;
    },
    useMemo(fn) {
      hookIndex += 1;
      return fn();
    },
    useEffect(fn) {
      hookIndex += 1;
      pendingEffects.push(fn);
    },
    ...ReactOverrides,
  };

  function render(hookFn, props) {
    hookIndex = 0;
    pendingEffects.length = 0;
    const result = hookFn(props);
    return { result, effects: pendingEffects.slice() };
  }

  async function runEffects(effects) {
    const cleanups = [];
    for (const effect of effects) {
      const cleanup = effect();
      if (typeof cleanup === 'function') cleanups.push(cleanup);
    }
    return cleanups;
  }

  return { React, render, runEffects };
}

async function flushPromises(times = 8) {
  for (let i = 0; i < times; i += 1) {
    await Promise.resolve();
    await new Promise((resolve) => setImmediate(resolve));
  }
}

function installBrowserGlobals() {
  const store = new Map();
  const localStorage = {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
  const sessionStore = new Map();
  const sessionStorage = {
    getItem(key) {
      return sessionStore.has(key) ? sessionStore.get(key) : null;
    },
    setItem(key, value) {
      sessionStore.set(key, String(value));
    },
    removeItem(key) {
      sessionStore.delete(key);
    },
    clear() {
      sessionStore.clear();
    },
    key(index) {
      return Array.from(sessionStore.keys())[index] || null;
    },
    get length() {
      return sessionStore.size;
    },
  };
  localStorage.key = (index) => Array.from(store.keys())[index] || null;
  Object.defineProperty(localStorage, 'length', {
    configurable: true,
    get() {
      return store.size;
    },
  });
  global.localStorage = localStorage;
  global.sessionStorage = sessionStorage;
  global.window = global;
  return localStorage;
}

module.exports = {
  createHookRuntime,
  flushPromises,
  installBrowserGlobals,
};

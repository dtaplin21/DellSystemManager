'use strict';

const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const Module = require('module');

const FRONTEND_SRC = path.resolve(__dirname, '../../../frontend/src');

function resolveTsPath(basePath) {
  const candidates = [
    basePath,
    `${basePath}.ts`,
    `${basePath}.tsx`,
    `${basePath}.js`,
    path.join(basePath, 'index.ts'),
    path.join(basePath, 'index.tsx'),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
}

function createFrontendLoader(mocks = {}) {
  const cache = new Map();

  function resolveRequest(request, parentFile) {
    if (mocks[request]) {
      return { mocked: true, exports: mocks[request] };
    }
    if (request.startsWith('@/')) {
      const resolved = resolveTsPath(path.join(FRONTEND_SRC, request.slice(2)));
      if (!resolved) {
        throw new Error(`Unable to resolve frontend module ${request}`);
      }
      return { mocked: false, filename: resolved };
    }
    if (request.startsWith('.')) {
      const resolved = resolveTsPath(path.resolve(path.dirname(parentFile), request));
      if (!resolved) {
        throw new Error(`Unable to resolve relative module ${request} from ${parentFile}`);
      }
      return { mocked: false, filename: resolved };
    }
    return { mocked: false, native: request };
  }

  function load(filename) {
    if (cache.has(filename)) {
      return cache.get(filename).exports;
    }
    const source = fs.readFileSync(filename, 'utf8');
    const transpiled = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2019,
        esModuleInterop: true,
        jsx: ts.JsxEmit.React,
        strict: false,
      },
      fileName: filename,
    }).outputText;

    const module = { exports: {} };
    cache.set(filename, module);

    const localRequire = (request) => {
      const resolved = resolveRequest(request, filename);
      if (resolved.mocked) return resolved.exports;
      if (resolved.native) return require(resolved.native);
      return load(resolved.filename);
    };
    localRequire.cache = Module.cache;

    const wrapper = new Function('exports', 'require', 'module', '__filename', '__dirname', transpiled);
    wrapper(module.exports, localRequire, module, filename, path.dirname(filename));
    return module.exports;
  }

  return {
    loadFile(relativeFromSrc) {
      return load(path.join(FRONTEND_SRC, relativeFromSrc));
    },
    loadAbsolute: load,
  };
}

function readFrontendSource(relativeFromSrc) {
  return fs.readFileSync(path.join(FRONTEND_SRC, relativeFromSrc), 'utf8');
}

module.exports = {
  FRONTEND_SRC,
  createFrontendLoader,
  readFrontendSource,
};

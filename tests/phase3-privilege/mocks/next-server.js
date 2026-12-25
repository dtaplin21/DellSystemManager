'use strict';

function json(body, init) {
  const status = (init && init.status) || 200;
  return {
    status,
    body,
    headers: (init && init.headers) || {},
    async json() {
      return body;
    },
  };
}

class NextRequest {
  constructor(input, init = {}) {
    this.url = typeof input === 'string' ? input : String(input);
    this.method = init.method || 'GET';
    this._headers = init.headers || {};
    this._body = init.body;
  }

  get headers() {
    const source = this._headers;
    return {
      get(name) {
        const key = String(name || '').toLowerCase();
        if (source && typeof source.get === 'function') {
          return source.get(name);
        }
        const entries = Object.entries(source || {});
        const match = entries.find(([headerName]) => headerName.toLowerCase() === key);
        return match ? match[1] : null;
      },
    };
  }

  async json() {
    if (typeof this._body === 'string') {
      return JSON.parse(this._body);
    }
    return this._body || {};
  }
}

const NextResponse = { json };

module.exports = {
  NextRequest,
  NextResponse,
};

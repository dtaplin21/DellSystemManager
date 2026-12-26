'use strict';

async function request(server, method, urlPath, options = {}) {
  const address = server.address();
  const headers = {
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  };

  const response = await fetch(`http://127.0.0.1:${address.port}${urlPath}`, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch (error) {
    json = null;
  }
  return {
    status: response.status,
    body: json,
    text,
    headers: response.headers,
  };
}

function authHeader(token) {
  return { Authorization: `Bearer ${token}` };
}

module.exports = {
  request,
  authHeader,
};

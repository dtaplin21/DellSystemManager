'use strict';

async function request(server, method, urlPath, options = {}) {
  const address = server.address();
  const headers = {
    ...(options.body !== undefined && options.rawBody === undefined && !options.formData
      ? { 'Content-Type': 'application/json' }
      : {}),
    ...(options.headers || {}),
  };

  let body;
  if (options.rawBody !== undefined) {
    body = options.rawBody;
  } else if (options.formData) {
    body = options.formData;
  } else if (options.body !== undefined) {
    body = JSON.stringify(options.body);
  }

  const response = await fetch(`http://127.0.0.1:${address.port}${urlPath}`, {
    method,
    headers,
    body,
  });
  const buffer = Buffer.from(await response.arrayBuffer());
  const text = buffer.toString('utf8');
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
    buffer,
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

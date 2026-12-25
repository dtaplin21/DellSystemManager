'use strict';

const http = require('http');

async function request(server, method, urlPath, options = {}) {
  const address = server.address();
  const headers = {
    ...(options.body !== undefined && !options.formData ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  };

  let body;
  if (options.formData) {
    body = options.formData;
  } else if (options.rawBody !== undefined) {
    body = options.rawBody;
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

function rawRequest(server, method, urlPath, options = {}) {
  const address = server.address();
  const headers = { ...(options.headers || {}) };
  let body;
  if (options.rawBody !== undefined) {
    body = Buffer.isBuffer(options.rawBody) ? options.rawBody : Buffer.from(String(options.rawBody));
  } else if (options.body !== undefined) {
    if (!headers['Content-Type'] && !headers['content-type']) {
      headers['Content-Type'] = 'application/json';
    }
    body = Buffer.from(JSON.stringify(options.body));
  }
  if (body && headers['Content-Length'] === undefined && headers['content-length'] === undefined) {
    headers['Content-Length'] = body.length;
  }

  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: address.port,
        path: urlPath,
        method,
        headers,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const buffer = Buffer.concat(chunks);
          const text = buffer.toString('utf8');
          let json = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch (error) {
            json = null;
          }
          resolve({
            status: res.statusCode,
            body: json,
            text,
            buffer,
            headers: res.headers,
          });
        });
      }
    );
    req.on('error', reject);
    if (body) {
      req.write(body);
    }
    req.end();
  });
}

function buildMultipart(parts, boundary = '----phase2authzboundary') {
  const chunks = [];
  (parts || []).forEach((part) => {
    chunks.push(Buffer.from(`--${boundary}\r\n`));
    if (part.filename !== undefined) {
      chunks.push(
        Buffer.from(
          `Content-Disposition: form-data; name="${part.name}"; filename="${part.filename}"\r\n` +
            `Content-Type: ${part.contentType || 'application/octet-stream'}\r\n\r\n`
        )
      );
      chunks.push(Buffer.isBuffer(part.value) ? part.value : Buffer.from(String(part.value)));
      chunks.push(Buffer.from('\r\n'));
    } else {
      chunks.push(Buffer.from(`Content-Disposition: form-data; name="${part.name}"\r\n\r\n`));
      chunks.push(Buffer.from(String(part.value)));
      chunks.push(Buffer.from('\r\n'));
    }
  });
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return {
    body: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

function authHeader(token) {
  return { Authorization: `Bearer ${token}` };
}

module.exports = {
  request,
  rawRequest,
  buildMultipart,
  authHeader,
};

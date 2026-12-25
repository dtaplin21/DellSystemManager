'use strict';

const CONNECTION_STRING_PATTERN =
  /\b(?:postgres(?:ql)?|redis|rediss|mongodb(?:\+srv)?|mysql):\/\/[^\s"'\\]+/gi;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._\-+=/]+/gi;
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9._-]+\.[A-Za-z0-9._-]+\b/g;
const TOKEN_PREVIEW_KEYS = /^(tokenPreview|urlPreview|authPreview|authorization|access_token|refresh_token)$/i;

function redactString(value) {
  if (typeof value !== 'string' || value.length === 0) {
    return value;
  }

  return value
    .replace(CONNECTION_STRING_PATTERN, '[REDACTED_CONNECTION_STRING]')
    .replace(BEARER_PATTERN, 'Bearer [REDACTED]')
    .replace(JWT_PATTERN, '[REDACTED_TOKEN]');
}

function redactValue(value, key) {
  if (value == null) {
    return value;
  }

  if (typeof key === 'string' && TOKEN_PREVIEW_KEYS.test(key)) {
    return '[REDACTED]';
  }

  if (typeof value === 'string') {
    return redactString(value);
  }

  if (Array.isArray(value)) {
    return value.map((entry) => redactValue(entry));
  }

  if (typeof value === 'object') {
    const output = {};
    for (const [childKey, childValue] of Object.entries(value)) {
      output[childKey] = redactValue(childValue, childKey);
    }
    return output;
  }

  return value;
}

function redactSecrets(input) {
  return redactValue(input);
}

module.exports = {
  redactSecrets,
  redactString,
};

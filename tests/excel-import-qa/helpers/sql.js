'use strict';

function sqlInfo(query) {
  if (!query) {
    return { text: '', params: [] };
  }
  if (typeof query === 'string') {
    return { text: query, params: [] };
  }
  if (!Array.isArray(query.queryChunks)) {
    return { text: String(query), params: [] };
  }

  const params = [];
  let text = '';
  for (const chunk of query.queryChunks) {
    if (chunk && typeof chunk === 'object' && Array.isArray(chunk.value)) {
      text += chunk.value.join('');
    } else {
      params.push(chunk);
      text += '?';
    }
  }
  return { text, params };
}

module.exports = { sqlInfo };

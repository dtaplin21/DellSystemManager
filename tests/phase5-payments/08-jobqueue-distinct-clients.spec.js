'use strict';

const path = require('path');
const { readRepoFile, ROOT } = require('./helpers/source');

function extractCreateClientBody(source) {
  const marker = source.search(/\bcreateClient\b/);
  if (marker < 0) {
    return null;
  }

  const braceStart = source.indexOf('{', marker);
  if (braceStart < 0) {
    return null;
  }

  let depth = 0;
  for (let index = braceStart; index < source.length; index += 1) {
    const character = source[index];
    if (character === '{') {
      depth += 1;
    } else if (character === '}') {
      depth -= 1;
      if (depth === 0) {
        return source.slice(braceStart + 1, index);
      }
    }
  }

  return null;
}

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

function returnExpressions(body) {
  return [...stripComments(body).matchAll(/\breturn\s+([^;]+);/g)].map((match) => match[1].trim());
}

function branchReturn(body, typeName) {
  const stripped = stripComments(body);
  const patterns = [
    new RegExp(`(?:case\\s+['"]${typeName}['"]\\s*:|type\\s*===\\s*['"]${typeName}['"]|type\\s*==\\s*['"]${typeName}['"])[\\s\\S]{0,240}?\\breturn\\s+([^;]+);`),
    new RegExp(`['"]${typeName}['"]\\s*:\\s*([^,}\\n]+)`),
  ];
  for (const pattern of patterns) {
    const match = stripped.match(pattern);
    if (match) {
      return match[1].trim();
    }
  }
  return null;
}

function returnsOneSharedClient(body) {
  const returns = returnExpressions(body);
  if (returns.length === 0) {
    return /this\.redisClient/.test(stripComments(body));
  }

  const uniqueReturns = new Set(returns);
  if (uniqueReturns.size === 1) {
    return true;
  }

  const subscriberReturn = branchReturn(body, 'subscriber');
  const bclientReturn = branchReturn(body, 'bclient');
  if (subscriberReturn && bclientReturn && subscriberReturn === bclientReturn) {
    return true;
  }

  return false;
}

describe('P5-08 Bull createClient must return distinct Redis clients', () => {
  afterEach(() => {
    delete process.env.PHASE5_REDIS_MODE;
  });

  test('runtime identity: client, subscriber, and bclient are distinct objects', async () => {
    process.env.PHASE5_REDIS_MODE = 'ready';
    const jobQueuePath = path.join(ROOT, 'backend/services/jobQueue.js');
    delete require.cache[require.resolve(jobQueuePath)];
    const jobQueue = require(jobQueuePath);
    await jobQueue.initialize();
    const queue = jobQueue.automationQueue;
    expect(queue).toBeTruthy();
    expect(queue.createdClients).toBeTruthy();
    const client = queue.createdClients.client;
    const subscriber = queue.createdClients.subscriber;
    const bclient = queue.createdClients.bclient;
    expect(client).toBeTruthy();
    expect(subscriber).toBeTruthy();
    expect(bclient).toBeTruthy();
    expect(subscriber).not.toBe(client);
    expect(bclient).not.toBe(client);
    expect(subscriber).not.toBe(bclient);
    await jobQueue.close();
  });

  test('source assertion: createClient does not return one shared client for subscriber and bclient', () => {
    const source = readRepoFile('backend/services/jobQueue.js');
    expect(source).toMatch(/\bcreateClient\b/);

    const body = extractCreateClientBody(source);
    expect(body).toBeTruthy();
    expect(returnsOneSharedClient(body)).toBe(false);

    const subscriberReturn = branchReturn(body, 'subscriber');
    const bclientReturn = branchReturn(body, 'bclient');
    if (subscriberReturn && bclientReturn) {
      expect(subscriberReturn).not.toBe(bclientReturn);
    }
  });
});

const STUBS = {
  pg: new URL('./mcp-stubs/pg.mjs', import.meta.url).href,
  winston: new URL('./mcp-stubs/winston.mjs', import.meta.url).href,
  '@modelcontextprotocol/sdk/server/index.js': new URL('./mcp-stubs/mcp-server.mjs', import.meta.url).href,
  '@modelcontextprotocol/sdk/server/stdio.js': new URL('./mcp-stubs/mcp-stdio.mjs', import.meta.url).href,
  '@modelcontextprotocol/sdk/types.js': new URL('./mcp-stubs/mcp-types.mjs', import.meta.url).href,
};

export async function resolve(specifier, context, nextResolve) {
  if (STUBS[specifier]) {
    return { url: STUBS[specifier], shortCircuit: true };
  }
  return nextResolve(specifier, context);
}

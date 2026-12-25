export class Server {
  setRequestHandler(schema, handler) {
    if (schema && schema.__callTool) {
      global.__phase2McpCallToolHandler = handler;
    }
  }
  async connect() {}
}

export default { Server };

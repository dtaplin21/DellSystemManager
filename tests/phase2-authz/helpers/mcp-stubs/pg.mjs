const PROJECT_A = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Owner A Project',
  user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
};
const PROJECT_B = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Owner B Project',
  user_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
};

export const queries = [];

export class Pool {
  constructor() {}
  on() {
    return this;
  }
  async query(sql, params = []) {
    queries.push({ sql, params });
    const normalized = String(sql).replace(/\s+/g, ' ').toLowerCase();
    if (normalized.includes('from projects') && !normalized.includes('where')) {
      return { rows: [PROJECT_A, PROJECT_B] };
    }
    if (normalized.includes('from panel_layouts')) {
      return { rows: [{ panels: [{ id: 'panel-a-001', secret: 'secret-layout-a' }] }] };
    }
    if (normalized.includes('from projects') && normalized.includes('where id') && normalized.includes('and user_id')) {
      const project = [PROJECT_A, PROJECT_B].find(
        (row) => row.id === params[0] && row.user_id === params[1]
      );
      return { rows: project ? [project] : [] };
    }
    if (normalized.includes('from projects') && normalized.includes('where id')) {
      const project = [PROJECT_A, PROJECT_B].find((row) => row.id === params[0]);
      return { rows: project ? [project] : [] };
    }
    if (normalized.includes('from projects') && normalized.includes('user_id')) {
      return { rows: [PROJECT_A, PROJECT_B].filter((row) => row.user_id === params[0]) };
    }
    return { rows: [] };
  }
  async end() {}
}

export default { Pool };

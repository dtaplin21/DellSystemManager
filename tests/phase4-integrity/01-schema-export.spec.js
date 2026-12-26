'use strict';

const schema = require('../../backend/db/schema');

describe('P4-01 schema export scan', () => {
  test('P4-01 panelLayouts is exported and panels table export is absent', () => {
    expect(schema.panelLayouts).toBeDefined();
    expect(schema.panelLayouts.panels).toBeDefined();
    expect(Object.prototype.hasOwnProperty.call(schema, 'panels')).toBe(false);
    expect(schema.panels).toBeUndefined();
  });
});

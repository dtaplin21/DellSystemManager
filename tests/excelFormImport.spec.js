jest.mock('../backend/db', () => ({
  queryWithRetry: jest.fn(),
}));
jest.mock('../backend/db/index', () => ({
  db: {},
  queryWithRetry: jest.fn(),
}));
jest.mock('../backend/services/panelLayoutService', () => ({
  _withLockedLayout: jest.fn(),
  _saveLayout: jest.fn(),
}));

const {
  panelKey,
  splitPanels,
  cleanDate,
  clean,
  readChoices,
  buildPlan,
} = require('../backend/services/excelFormImport');
const { FORMS } = require('../backend/services/excelFormFields');

describe('excel import panel numbers', () => {
  test('treats P-012, Panel 12, and 12 as the same panel', () => {
    expect(panelKey('P-012')).toBe('12');
    expect(panelKey('Panel 12')).toBe('12');
    expect(panelKey('12')).toBe('12');
  });

  test('keeps 12A and P-1-12 distinct from panel 12', () => {
    expect(panelKey('12A')).toBe('12A');
    expect(panelKey('P-1-12')).toBe('P-1-12');
    expect(panelKey('12A')).not.toBe(panelKey('12'));
  });

  test('splits seam logs written as 12-13', () => {
    expect(splitPanels('12-13', 'panel_seaming')).toEqual(['12', '13']);
    expect(splitPanels('12/13', 'panel_seaming')).toEqual(['12', '13']);
  });
});

describe('excel import cell cleaning', () => {
  test('reads US month/day/year dates', () => {
    expect(cleanDate('3/4/2026')).toEqual({ date: '2026-03-04', time: null });
  });

  test('rejects impossible dates', () => {
    expect(cleanDate('2/31/2026')).toBeNull();
  });

  test('rejects metric headings for numeric fields', () => {
    const result = clean('12', FORMS.panel_placement.fields.width, 'Width (m)');
    expect(result.problem).toMatch(/metric/);
  });

  test('maps pass/fail choices', () => {
    expect(clean('p', FORMS.destructive.fields.passFail, 'Result')).toEqual({ value: 'Pass' });
  });
});

describe('excel import choices and planning', () => {
  const table = {
    id: 't0',
    sheet: 'Placement',
    title: 'Panel Placement',
    headers: ['Panel #', 'Date', 'Width', 'Length', 'Location'],
    rows: [
      { row: 2, cells: ['P-1', '3/4/2026', 22, 100, 'Cell 1'] },
      { row: 3, cells: ['', '3/4/2026', 22, 100, 'Cell 1'] },
    ],
    formType: 'panel_placement',
    columns: { 0: 'panelNumber', 1: 'dateTime', 2: 'width', 3: 'length', 4: 'locationDescription' },
    confidence: 0.9,
  };

  test('drops unknown fields and duplicate column assignments from browser choices', () => {
    const choices = readChoices([table], {
      tables: [
        {
          id: 't0',
          formType: 'panel_placement',
          columns: { 0: 'panelNumber', 1: 'panelNumber', 2: 'notAField', 9: 'width' },
        },
      ],
    });
    expect(choices.tables[0].columns).toEqual({ 0: 'panelNumber' });
  });

  test('blocks a placement row whose panel number is empty', () => {
    const choices = readChoices([table], {
      createPanels: true,
      defaultWidth: 22,
      defaultLength: 100,
    });
    const plan = buildPlan([table], choices, [], []);
    expect(plan.forms).toHaveLength(1);
    expect(plan.tables[0].blocked).toEqual([
      { row: 3, reason: 'Panel Number is empty or unreadable' },
    ]);
    expect(plan.newPanels).toHaveLength(1);
    expect(plan.newPanels[0].mapped.panelNumber).toBe('P-1');
  });

  test('skips a row whose key was already imported', () => {
    const choices = readChoices([table], {
      createPanels: true,
      defaultWidth: 22,
      defaultLength: 100,
    });
    const first = buildPlan([table], choices, [], []);
    const second = buildPlan([table], choices, [], [first.forms[0].rowKey]);
    expect(second.forms).toHaveLength(0);
    expect(second.tables[0].alreadyImported).toBe(1);
  });
});

// The one list of forms and fields the Excel import can fill.
// Field names match the mobile app forms (QC APP/Models/AsbuiltForm.swift).
//   key: true      -> a row without it cannot become a form
//   required: true -> the form is created, but flagged for review if it is missing
const PASS_FAIL = {
  pass: 'Pass',
  passed: 'Pass',
  p: 'Pass',
  fail: 'Fail',
  failed: 'Fail',
  f: 'Fail',
};
const PASS_FAIL_NA = { ...PASS_FAIL, 'n/a': 'N/A', na: 'N/A' };
const DIRECTION = {
  n: 'North',
  north: 'North',
  s: 'South',
  south: 'South',
  e: 'East',
  east: 'East',
  w: 'West',
  west: 'West',
};
const PLACEMENT = {
  'single panel': 'Single Panel',
  panel: 'Single Panel',
  seam: 'Seam Between Panels',
  'seam between panels': 'Seam Between Panels',
};

const text = (label, aliases = [], extra = {}) => ({ label, type: 'text', aliases, ...extra });
const number = (label, aliases = [], extra = {}) => ({ label, type: 'number', aliases, ...extra });
const choice = (label, options, aliases = [], extra = {}) => ({
  label,
  type: 'choice',
  options,
  aliases,
  ...extra,
});

const dateTime = {
  label: 'Date & Time',
  type: 'datetime',
  aliases: ['date', 'date placed', 'date welded', 'day'],
  required: true,
};
const date = {
  label: 'Date',
  type: 'date',
  aliases: ['date', 'repair date', 'test date'],
  required: true,
};
const time = { label: 'Time of day', type: 'time', aliases: ['time', 'start time', 'hour'] };
const panelNumbers = text('Panel Numbers', ['panel #', 'panels', 'seam', 'seam #', 'panel/panel'], {
  key: true,
});
const weldSettings = {
  machineNumber: text('Machine Number', ['machine #', 'welder #', 'unit']),
  wedgeTemp: number('Wedge Temperature (°F)', ['wedge temp', 'machine temp', 'temp set']),
  nipRollerSpeed: text('Nip Roller Speed', ['speed', 'machine speed', 'ft/min']),
  barrelTemp: number('Barrel Temperature (°F)', ['barrel temp', 'extruder barrel']),
  preheatTemp: number('Preheat Temperature (°F)', ['preheat temp']),
};
const testValues = {
  trackPeelInside: number('Track Peel Inside', ['peel inside', 'inside track', 'peel A']),
  trackPeelOutside: number('Track Peel Outside', ['peel outside', 'outside track', 'peel B']),
  tensileLbsPerIn: number('Tensile (lbs/in)', ['shear', 'tensile strength', 'ppi']),
  tensileRate: text('Tensile Rate', ['pull rate', 'in/min']),
};

const FORMS = {
  panel_placement: {
    label: 'Panel Placement',
    fields: {
      dateTime,
      time,
      panelNumber: text('Panel Number', ['panel #', 'panel id', 'panel'], { key: true }),
      rollNumber: text('Roll Number', ['roll #', 'roll id', 'roll']),
      width: number('Panel Width (ft)', ['width', 'panel width']),
      length: number('Panel Length (ft)', ['length', 'deployed length', 'panel length']),
      material: text('Material', ['liner type', 'geomembrane', 'HDPE', 'LLDPE']),
      thickness: number('Thickness (mil)', ['mil', 'thickness']),
      locationDescription: text(
        'Location Description',
        ['location', 'panel location', 'area', 'cell'],
        { required: true }
      ),
      locationNote: text('Location Note', ['comments', 'remarks', 'notes']),
      weatherComments: text('Weather Comments', ['weather', 'conditions']),
    },
  },
  panel_seaming: {
    label: 'Panel Seaming',
    fields: {
      dateTime,
      time,
      panelNumbers,
      seamLength: number('Seam Length (ft)', ['length', 'length welded']),
      seamerInitials: text('Seamer Initials', ['seamer', 'welder', 'operator', 'technician'], {
        required: true,
      }),
      ...weldSettings,
      ...testValues,
      vboxPassFail: choice('VBox Result', PASS_FAIL_NA, ['vacuum box', 'pass/fail', 'result'], {
        required: true,
      }),
      weatherComments: text('Weather Comments', ['weather', 'comments', 'remarks']),
    },
  },
  non_destructive: {
    label: 'Non-Destructive Testing',
    fields: {
      dateTime,
      time,
      panelNumbers,
      operatorInitials: text(
        'Operator Initials',
        ['tester', 'inspector', 'operator', 'tested by'],
        { required: true }
      ),
      vboxPassFail: choice(
        'VBox Result',
        PASS_FAIL,
        ['vacuum box', 'air test', 'pass/fail', 'result'],
        { required: true }
      ),
      notes: text('Notes', ['comments', 'remarks']),
    },
  },
  trial_weld: {
    label: 'Trial Weld',
    fields: {
      dateTime: { ...dateTime, key: true },
      time,
      seamerInitials: text('Seamer Initials', ['seamer', 'welder', 'operator', 'technician'], {
        required: true,
      }),
      ...weldSettings,
      ...testValues,
      passFail: choice('Result', PASS_FAIL, ['pass/fail', 'result'], { required: true }),
      ambientTemp: number('Ambient Temperature (°F)', ['ambient', 'air temp']),
      comments: text('Comments', ['notes', 'remarks']),
    },
  },
  repairs: {
    label: 'Repairs',
    fields: {
      date,
      panelNumbers,
      repairId: text('Repair ID', ['repair #', 'repair no', 'patch #'], { key: true }),
      placementType: choice('Placement Type', PLACEMENT, ['single panel or seam'], {
        required: true,
      }),
      locationDistance: number('Distance (feet)', ['distance', 'ft from end'], { required: true }),
      locationDirection: choice(
        'Direction from North',
        DIRECTION,
        ['direction', 'from which end'],
        { required: true }
      ),
      locationDescription: text('Location Description', ['location']),
      extruderNumber: text('Extruder Number', ['extruder #', 'machine #']),
      operatorInitials: text('Operator Initials', ['operator', 'technician', 'repaired by']),
      typeDetailLocation: text('Type/Detail/Location', ['repair type', 'defect', 'description']),
      vboxPassFail: choice('VBox Result', PASS_FAIL, ['vacuum box', 'pass/fail', 'result']),
    },
  },
  destructive: {
    label: 'Destructive Testing',
    fields: {
      date,
      panelNumbers,
      sampleId: text('Sample ID', ['sample #', 'DT #', 'destruct #'], { key: true }),
      testerInitials: text('Tester Initials', ['tester', 'tested by', 'lab technician']),
      machineNumber: weldSettings.machineNumber,
      ...testValues,
      passFail: choice('Result', PASS_FAIL, ['pass/fail', 'result'], { required: true }),
      comments: text('Comments', ['notes', 'remarks', 'location']),
    },
  },
};

module.exports = { FORMS };

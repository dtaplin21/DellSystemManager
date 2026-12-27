const ExcelJS = require('exceljs');

function normalizeCellValue(value) {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return value;
  }
  if (typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value.richText)) {
    return value.richText.map(part => part.text || '').join('');
  }
  if (Object.prototype.hasOwnProperty.call(value, 'result')) {
    return normalizeCellValue(value.result);
  }
  if (typeof value.text === 'string') {
    return value.text;
  }
  if (typeof value.hyperlink === 'string' && typeof value.text === 'string') {
    return value.text;
  }
  return String(value);
}

function worksheetToMatrix(worksheet) {
  const matrix = [];
  const rowCount = worksheet.rowCount || 0;
  const columnCount = worksheet.columnCount || 0;
  for (let rowNumber = 1; rowNumber <= rowCount; rowNumber += 1) {
    const row = worksheet.getRow(rowNumber);
    const values = [];
    for (let columnNumber = 1; columnNumber <= columnCount; columnNumber += 1) {
      values.push(normalizeCellValue(row.getCell(columnNumber).value));
    }
    matrix.push(values);
  }
  return matrix;
}

function matrixToObjects(matrix) {
  if (!matrix.length) {
    return [];
  }
  const headers = matrix[0].map((header, index) =>
    header === null || header === undefined || String(header).trim() === ''
      ? `column_${index + 1}`
      : String(header)
  );
  return matrix.slice(1).map(row => {
    const record = {};
    headers.forEach((header, index) => {
      record[header] = row[index] === null || row[index] === undefined ? undefined : row[index];
    });
    return record;
  });
}

async function loadWorkbookFromBuffer(buffer) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  return workbook;
}

async function loadWorkbookFromFile(filePath) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath);
  return workbook;
}

async function readFirstSheetMatrix(buffer) {
  const workbook = await loadWorkbookFromBuffer(buffer);
  const worksheet = workbook.worksheets[0];
  if (!worksheet) {
    return [];
  }
  return worksheetToMatrix(worksheet);
}

async function readFirstSheetObjectsFromFile(filePath) {
  const workbook = await loadWorkbookFromFile(filePath);
  const worksheet = workbook.worksheets[0];
  if (!worksheet) {
    return { workbook, worksheet: null, matrix: [], rows: [] };
  }
  const matrix = worksheetToMatrix(worksheet);
  return {
    workbook,
    worksheet,
    matrix,
    rows: matrixToObjects(matrix),
  };
}

module.exports = {
  normalizeCellValue,
  worksheetToMatrix,
  matrixToObjects,
  loadWorkbookFromBuffer,
  loadWorkbookFromFile,
  readFirstSheetMatrix,
  readFirstSheetObjectsFromFile,
};

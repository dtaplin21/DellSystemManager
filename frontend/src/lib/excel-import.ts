import ExcelJS from 'exceljs';

interface PanelRecord {
  date: string;
  panelNumber: string;
  length: number;
  width: number;
  rollNumber: string;
  location: string;
}

function cellValue(value: ExcelJS.CellValue): unknown {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return value;
  }
  if (typeof value !== 'object') {
    return value;
  }
  if ('richText' in value && Array.isArray(value.richText)) {
    return value.richText.map(part => part.text || '').join('');
  }
  if ('result' in value) {
    return cellValue(value.result as ExcelJS.CellValue);
  }
  if ('text' in value && typeof value.text === 'string') {
    return value.text;
  }
  return String(value);
}

function worksheetToObjects(worksheet: ExcelJS.Worksheet): Record<string, unknown>[] {
  const matrix: unknown[][] = [];
  worksheet.eachRow({ includeEmpty: true }, row => {
    const values: unknown[] = [];
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      values[colNumber - 1] = cellValue(cell.value);
    });
    matrix.push(values);
  });
  if (matrix.length === 0) {
    return [];
  }
  const headers = matrix[0].map((header, index) =>
    header === null || header === undefined || String(header).trim() === ''
      ? `column_${index + 1}`
      : String(header)
  );
  return matrix.slice(1).map(row => {
    const record: Record<string, unknown> = {};
    headers.forEach((header, index) => {
      record[header] = row[index];
    });
    return record;
  });
}

/**
 * Parses panel data from an Excel file
 */
export async function parseExcelPanels(file: File): Promise<PanelRecord[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await file.arrayBuffer());
  const worksheet = workbook.worksheets[0];
  if (!worksheet) {
    throw new Error('Excel file has no worksheets');
  }

  const jsonData = worksheetToObjects(worksheet);
  return jsonData.map((row): PanelRecord => {
    if (!row['Panel Number'] && !row['PanelNumber'] && !row['Panel #']) {
      throw new Error('Panel Number is required in Excel file');
    }

    let dateStr = (row['Date'] ||
      row['Installation Date'] ||
      new Date().toISOString().slice(0, 10)) as string | Date;
    if (dateStr instanceof Date) {
      dateStr = dateStr.toISOString().slice(0, 10);
    }

    return {
      date: String(dateStr),
      panelNumber: String(row['Panel Number'] || row['PanelNumber'] || row['Panel #'] || ''),
      length: parseFloat(String(row['Length'] || row['Length (ft)'] || '100')),
      width: parseFloat(String(row['Width'] || row['Width (ft)'] || '40')),
      rollNumber: String(row['Roll Number'] || row['RollNumber'] || row['Roll #'] || ''),
      location: String(row['Location'] || row['Position'] || row['Comment'] || ''),
    };
  });
}

/**
 * Generates a template Excel file for panel import
 */
export async function generateTemplateFile(): Promise<Blob> {
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('Panels');
  worksheet.columns = [
    { header: 'Date', key: 'Date' },
    { header: 'Panel Number', key: 'Panel Number' },
    { header: 'Length (ft)', key: 'Length (ft)' },
    { header: 'Width (ft)', key: 'Width (ft)' },
    { header: 'Roll Number', key: 'Roll Number' },
    { header: 'Location', key: 'Location' },
  ];
  worksheet.addRow({
    Date: '2025-05-14',
    'Panel Number': 'A1',
    'Length (ft)': 100,
    'Width (ft)': 40,
    'Roll Number': 'R-101',
    Location: 'Northeast corner',
  });
  worksheet.addRow({
    Date: '2025-05-14',
    'Panel Number': 'A2',
    'Length (ft)': 100,
    'Width (ft)': 40,
    'Roll Number': 'R-102',
    Location: 'Adjacent to A1',
  });

  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

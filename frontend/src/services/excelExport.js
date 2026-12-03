import { strToU8, zipSync } from 'fflate';

const escapeXml = (value) => String(value ?? '')
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;');

const columnName = (index) => {
  let value = index;
  let name = '';
  while (value >= 0) {
    name = String.fromCharCode((value % 26) + 65) + name;
    value = Math.floor(value / 26) - 1;
  }
  return name;
};

const normalizeSheetNames = (sheets) => {
  const usedNames = new Set();
  return sheets.map((sheet, index) => {
    const baseName = String(sheet.name || `Sheet${index + 1}`)
      .replace(/[\[\]:*?\/\\]/g, '')
      .slice(0, 31) || `Sheet${index + 1}`;
    let name = baseName;
    let suffix = 1;
    while (usedNames.has(name.toLowerCase())) {
      const ending = ` (${suffix})`;
      name = `${baseName.slice(0, 31 - ending.length)}${ending}`;
      suffix += 1;
    }
    usedNames.add(name.toLowerCase());
    return { ...sheet, name };
  });
};

const worksheetXml = (rows) => {
  const rowXml = rows.map((row, rowIndex) => {
    const cells = row.map((value, columnIndex) => {
      const cellAddress = `${columnName(columnIndex)}${rowIndex + 1}`;
      if (typeof value === 'number' && Number.isFinite(value)) {
        return `<c r="${cellAddress}"><v>${value}</v></c>`;
      }
      return `<c r="${cellAddress}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
    }).join('');
    return `<row r="${rowIndex + 1}">${cells}</row>`;
  }).join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXml}</sheetData></worksheet>`;
};

export const createExcelWorkbook = (sheets) => {
  if (!Array.isArray(sheets) || sheets.length === 0) {
    throw new TypeError('At least one worksheet is required.');
  }
  if (sheets.some((sheet) => !Array.isArray(sheet.data))) {
    throw new TypeError('Each worksheet must have a rows array.');
  }

  const normalizedSheets = normalizeSheetNames(sheets);
  const files = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
${normalizedSheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}
</Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets>${normalizedSheets.map((sheet, index) => `<sheet name="${escapeXml(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('')}</sheets>
</workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${normalizedSheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join('')}
</Relationships>`,
  };

  normalizedSheets.forEach((sheet, index) => {
    files[`xl/worksheets/sheet${index + 1}.xml`] = worksheetXml(sheet.data);
  });

  return zipSync(Object.fromEntries(
    Object.entries(files).map(([path, content]) => [path, strToU8(content)])
  ));
};

export const getTableExportRows = (table) => {
  const headerRow = table?.tHead?.rows?.[table.tHead.rows.length - 1];
  const body = table?.tBodies?.[0];
  if (!headerRow || !body) throw new TypeError('A table with headers and body is required.');

  const headers = Array.from(headerRow.cells, (cell) => (cell.innerText || cell.textContent || '').trim());
  const excludedColumns = new Set();
  headers.forEach((header, index) => {
    if (
      headerRow.cells[index]?.hasAttribute?.('data-export-ignore')
      || /^(actions?|adjust|payslip)$/i.test(header)
    ) excludedColumns.add(index);
  });

  const includedIndexes = headers.map((_, index) => index).filter((index) => !excludedColumns.has(index));
  const dataRows = Array.from(body.rows)
    .filter((row) => row.cells.length > 0
      && !row.classList?.contains('expandable-table-details-row')
      && !Array.from(row.cells).some((cell) => cell.colSpan > 1));
  const rowDetails = dataRows.map((row) => {
    const detailsRow = row.nextElementSibling;
    if (!detailsRow?.classList?.contains('expandable-table-details-row')) return [];

    return Array.from(detailsRow.querySelectorAll('[data-export-detail]'), (detail) => {
      const value = detail.querySelector('.expandable-table-detail-value');
      return [
        detail.getAttribute('data-export-label') || '',
        value?.querySelector?.('button') ? '' : value?.textContent?.trim() || '',
      ];
    });
  });
  const detailHeaders = Array.from(new Set(rowDetails.flatMap((details) => details.map(([label]) => label))));
  const rows = dataRows.map((row, rowIndex) => {
    const visibleValues = includedIndexes.map((index) => {
      const cell = row.cells[index];
      if (cell?.querySelector?.('button')) return '';
      return (cell?.innerText || cell?.textContent || '').trim();
    });
    const valuesByLabel = new Map(rowDetails[rowIndex]);
    return [...visibleValues, ...detailHeaders.map((label) => valuesByLabel.get(label) || '')];
  });

  return [
    [...includedIndexes.map((index) => headers[index]), ...detailHeaders],
    ...rows,
  ];
};

export const downloadExcelWorkbook = (fileName, sheets) => {
  const workbook = createExcelWorkbook(sheets);
  const blob = new Blob([workbook], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeName = String(fileName || 'export')
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-')
    .replace(/\.xlsx$/i, '') || 'export';
  link.href = url;
  link.download = `${safeName}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

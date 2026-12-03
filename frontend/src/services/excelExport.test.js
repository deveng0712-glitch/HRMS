import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { createExcelWorkbook, getTableExportRows } from './excelExport.js';

test('creates a valid workbook with escaped, non-formula cell values', () => {
  const workbook = unzipSync(createExcelWorkbook([{
    name: 'Monthly / Payroll',
    data: [
      ['Employee', 'Notes'],
      ['R&D <Team>', '=not a formula', 1200.5],
    ],
  }]));
  const workbookXml = strFromU8(workbook['xl/workbook.xml']);
  const worksheetXml = strFromU8(workbook['xl/worksheets/sheet1.xml']);

  assert.match(workbookXml, /name="Monthly  Payroll"/);
  assert.match(worksheetXml, /R&amp;D &lt;Team&gt;/);
  assert.match(worksheetXml, />=not a formula</);
  assert.match(worksheetXml, /<c r="C2"><v>1200\.5<\/v><\/c>/);
  assert.doesNotMatch(worksheetXml, /<f>/);
});

test('creates separate worksheets for multi-part reports', () => {
  const workbook = unzipSync(createExcelWorkbook([
    { name: 'Summary', data: [['Metric', 'Value'], ['Employees', 12]] },
    { name: 'Summary', data: [['Month', 'Joined'], ['January', 2]] },
  ]));
  const workbookXml = strFromU8(workbook['xl/workbook.xml']);

  assert.match(workbookXml, /name="Summary"/);
  assert.match(workbookXml, /name="Summary \(1\)"/);
  assert.ok(workbook['xl/worksheets/sheet2.xml']);
});

test('exports visible table columns and skips controls and placeholder rows', () => {
  const table = {
    tHead: {
      rows: [{
        cells: [
          { textContent: 'Employee' },
          { textContent: 'Status' },
          { textContent: 'Review' },
          { textContent: 'Actions' },
        ],
      }],
    },
    tBodies: [{
      rows: [
        {
          cells: [
            { textContent: 'A. Employee' },
            { textContent: 'Active' },
            { textContent: 'Approve', querySelector: () => ({}) },
            { textContent: 'Edit Delete' },
          ],
        },
        { cells: [{ textContent: 'No matching rows', colSpan: 4 }] },
      ],
    }],
  };

  assert.deepEqual(getTableExportRows(table), [
    ['Employee', 'Status', 'Review'],
    ['A. Employee', 'Active', ''],
  ]);
});

test('exports expandable row details without the expand control or detail layout row', () => {
  const detail = {
    getAttribute: () => 'Basic salary',
    querySelector: () => ({ textContent: '₹45,000' }),
  };
  const receiptDetail = {
    getAttribute: () => 'Receipt',
    querySelector: () => ({ querySelector: () => ({}) }),
  };
  const detailsRow = {
    classList: { contains: (name) => name === 'expandable-table-details-row' },
    querySelectorAll: () => [detail, receiptDetail],
  };
  const dataRow = {
    cells: [
      { textContent: '+', querySelector: () => ({}) },
      { textContent: 'A. Employee' },
      { textContent: 'Paid' },
    ],
    nextElementSibling: detailsRow,
  };
  const table = {
    tHead: {
      rows: [{
        cells: [
          { textContent: '', hasAttribute: (name) => name === 'data-export-ignore' },
          { textContent: 'Employee' },
          { textContent: 'Status' },
        ],
      }],
    },
    tBodies: [{
      rows: [
        dataRow,
        { cells: [{ textContent: 'Basic salary ₹45,000', colSpan: 3 }], classList: { contains: () => true } },
      ],
    }],
  };

  assert.deepEqual(getTableExportRows(table), [
    ['Employee', 'Status', 'Basic salary', 'Receipt'],
    ['A. Employee', 'Paid', '₹45,000', ''],
  ]);
});

import { Download } from 'lucide-react';
import { downloadExcelWorkbook, getTableExportRows } from '../services/excelExport';

const ExportExcelButton = ({
  fileName,
  sheetName,
  sheets,
  disabled = false,
  visible = true,
}) => {
  const exportVisibleRows = (event) => {
    const workbookSheets = sheets || [{
      name: sheetName,
      data: getTableExportRows(
        event.currentTarget.closest('.table-responsive')?.querySelector('table')
      ),
    }];
    downloadExcelWorkbook(fileName, workbookSheets);
  };

  if (!visible) return null;

  return (
    <div className="d-flex justify-content-end mb-2">
      <button
        type="button"
        className="btn btn-sm btn-outline-success"
        onClick={exportVisibleRows}
        disabled={disabled}
      >
        <Download size={15} className="me-1" />
        Export to Excel
      </button>
    </div>
  );
};

export default ExportExcelButton;

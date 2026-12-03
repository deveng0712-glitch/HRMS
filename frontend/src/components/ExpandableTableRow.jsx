import { useId, useState } from 'react';

const ExpandableTableRow = ({
  children,
  colSpan,
  details,
  label = 'record',
}) => {
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();

  return (
    <>
      <tr className="expandable-table-row">
        <td className="table-expand-cell">
          <button
            type="button"
            className="table-expand-button"
            aria-label={`${expanded ? 'Collapse' : 'Expand'} details for ${label}`}
            aria-expanded={expanded}
            aria-controls={detailsId}
            onClick={() => setExpanded((current) => !current)}
          >
            {expanded ? '−' : '+'}
          </button>
        </td>
        {children}
      </tr>
      <tr
        id={detailsId}
        className="expandable-table-details-row"
        hidden={!expanded}
      >
        <td colSpan={colSpan}>
          <div className="expandable-table-details-grid">
            {details.map(({ label: detailLabel, value }, index) => (
              <div
                className="expandable-table-detail"
                data-export-detail
                data-export-label={detailLabel}
                key={`${detailLabel}-${index}`}
              >
                <span className="expandable-table-detail-label">{detailLabel}</span>
                <div className="expandable-table-detail-value">
                  {value ?? '—'}
                </div>
              </div>
            ))}
          </div>
        </td>
      </tr>
    </>
  );
};

export default ExpandableTableRow;

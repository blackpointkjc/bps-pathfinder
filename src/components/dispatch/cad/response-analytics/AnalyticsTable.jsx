import { Fragment, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useIsMobile } from '@/hooks/use-mobile';
import { pageSlice } from './analyticsFormat';

/**
 * One full-width table surface shared by every analytics tab: sticky headers,
 * pagination, expandable detail rows, and stacked cards on phones so no column
 * is ever clipped or hidden.
 */
export default function AnalyticsTable({ columns, rows = [], rowKey, label, empty, loading, renderDetails, resetKey }) {
  const isMobile = useIsMobile();
  const [page, setPage] = useState(1);
  const [openKey, setOpenKey] = useState(null);

  useEffect(() => {
    setPage(1);
    setOpenKey(null);
  }, [resetKey]);

  const view = pageSlice(rows, page);
  const toggle = key => setOpenKey(current => (current === key ? null : key));

  return (
    <div className="ra-table-panel">
      {loading ? (
        <p className="ra-empty">Loading property alert records…</p>
      ) : !view.total ? (
        <p className="ra-empty">{empty}</p>
      ) : isMobile ? (
        <ul className="ra-cards">
          {view.items.map(row => {
            const key = rowKey(row);
            const open = openKey === key;
            return (
              <li key={key} className="ra-card" data-open={open || undefined}>
                <div className="ra-card-head">{columns[0].render(row)}</div>
                <dl className="ra-card-fields">
                  {columns.slice(1).map(column => (
                    <div key={column.key}>
                      <dt>{column.label}</dt>
                      <dd>{column.render(row)}</dd>
                    </div>
                  ))}
                </dl>
                {renderDetails && (
                  <button type="button" className="ra-card-more" aria-expanded={open} onClick={() => toggle(key)}>
                    {open ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />}
                    {open ? 'Hide details' : 'Details'}
                  </button>
                )}
                {open && renderDetails && <div className="ra-details">{renderDetails(row)}</div>}
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="ra-table-wrap">
          <table className="ra-table">
            <caption className="ra-sr">{label}</caption>
            <thead>
              <tr>
                {renderDetails && <th scope="col" className="ra-col-toggle"><span className="ra-sr">Details</span></th>}
                {columns.map(column => (
                  <th key={column.key} scope="col" className={column.className || ''}>{column.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.items.map(row => {
                const key = rowKey(row);
                const open = openKey === key;
                return (
                  <Fragment key={key}>
                    <tr
                      data-open={open || undefined}
                      className={renderDetails ? 'ra-row-clickable' : undefined}
                      onClick={renderDetails ? () => toggle(key) : undefined}
                    >
                      {renderDetails && (
                        <td className="ra-col-toggle">
                          <button
                            type="button"
                            aria-expanded={open}
                            aria-label={open ? 'Hide incident details' : 'Show incident details'}
                            onClick={event => {
                              event.stopPropagation();
                              toggle(key);
                            }}
                          >{open ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}</button>
                        </td>
                      )}
                      {columns.map(column => (
                        <td key={column.key} className={column.className || ''}>{column.render(row)}</td>
                      ))}
                    </tr>
                    {open && renderDetails && (
                      <tr className="ra-detail-row">
                        <td colSpan={columns.length + 1}><div className="ra-details">{renderDetails(row)}</div></td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {view.total > 0 && (
        <footer className="ra-pager">
          <span>Showing {view.start + 1}–{view.end} of {view.total}</span>
          <div>
            <button type="button" onClick={() => setPage(view.page - 1)} disabled={view.page <= 1}>Previous</button>
            <span>Page {view.page} of {view.pages}</span>
            <button type="button" onClick={() => setPage(view.page + 1)} disabled={view.page >= view.pages}>Next</button>
          </div>
        </footer>
      )}
    </div>
  );
}
import type { ReactNode } from 'react';

export interface TableColumn<T> {
  key: string;
  header: string;
  headerNode?: ReactNode;
  ariaSort?: 'ascending' | 'descending' | 'none';
  align?: 'left' | 'right';
  render: (row: T) => ReactNode;
}

export interface TableProps<T> {
  columns: TableColumn<T>[];
  rows: T[];
  keyExtractor: (row: T) => string;
  onRowClick?: (row: T) => void;
  ariaLabel: string;
}

export function Table<T>({
  columns,
  rows,
  keyExtractor,
  onRowClick,
  ariaLabel,
}: TableProps<T>) {
  return (
    <div className="sv-table-wrap">
      <table className="sv-table" aria-label={ariaLabel}>
        <thead>
          <tr>
            {columns.map((col) => (
              <th
                key={col.key}
                scope="col"
                aria-sort={col.ariaSort}
                className={col.align === 'right' ? 'text-right' : 'text-left'}
              >
                {col.headerNode ?? col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const rowKey = keyExtractor(row);
            return (
              <tr
                key={rowKey}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                tabIndex={onRowClick ? 0 : undefined}
                onKeyDown={
                  onRowClick
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onRowClick(row);
                        }
                      }
                    : undefined
                }
                className={onRowClick ? 'sv-table-row--clickable' : undefined}
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={col.align === 'right' ? 'text-right' : 'text-left'}
                  >
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

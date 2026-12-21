import { ExternalLink } from 'lucide-react';
import { Chip, type ChipTone } from './Chip';
import { formatINR } from '../../lib/utils';

export interface MediatorSpreadsheetRow {
  id: string;
  orderDate: string;
  orderRef: string;
  reviewerName: string;
  productName: string;
  brandName?: string;
  orderAmount: number;
  commission?: number;
  commissionPaid?: boolean;
  statusLabel: string;
  statusTone: ChipTone;
  screenshotUrl?: string;
  finalReviewScreenshotUrl?: string;
  finalScreenshotLabel?: string;
}

export interface MediatorOrdersSpreadsheetProps {
  ariaLabel: string;
  rows: MediatorSpreadsheetRow[];
  modalScroll?: boolean;
  onRowClick?: (row: MediatorSpreadsheetRow) => void;
}

export function MediatorOrdersSpreadsheet({
  ariaLabel,
  rows,
  modalScroll = false,
  onRowClick,
}: MediatorOrdersSpreadsheetProps) {
  return (
    <div
      className={`sv-sheet-scroll overflow-x-auto w-full ${
        modalScroll ? 'sv-sheet-scroll--modal' : ''
      }`.trim()}
    >
      <table className="sv-spreadsheet-table" aria-label={ariaLabel}>
        <thead>
          <tr>
            <th scope="col" className="text-left">
              Date
            </th>
            <th scope="col" className="text-left">
              Order No.
            </th>
            <th scope="col" className="text-left">
              Reviewer Name
            </th>
            <th scope="col" className="text-left">
              Product
            </th>
            <th scope="col" className="text-right">
              Amount
            </th>
            <th scope="col" className="text-left">
              Status
            </th>
            <th scope="col" className="text-left">
              Order Proof
            </th>
            <th scope="col" className="text-left whitespace-nowrap">
              Review / Rating
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.id}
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
              <td className="text-left whitespace-nowrap tabular-nums text-ink-secondary text-xs sm:text-sm">
                {row.orderDate}
              </td>

              <td className="text-left whitespace-nowrap tabular-nums font-semibold text-ink text-xs sm:text-sm">
                #{row.orderRef}
              </td>

              <td className="text-left text-ink text-xs sm:text-sm">
                <span className="block max-w-40 truncate" title={row.reviewerName}>
                  {row.reviewerName}
                </span>
              </td>

              <td className="text-left text-ink text-xs sm:text-sm">
                <div className="flex flex-col min-w-0 max-w-60">
                  <span
                    className="font-medium text-ink truncate"
                    title={row.productName}
                  >
                    {row.productName}
                  </span>
                  {row.brandName && (
                    <span className="sv-micro text-ink-secondary truncate">
                      {row.brandName}
                    </span>
                  )}
                </div>
              </td>

              <td className="text-right whitespace-nowrap tabular-nums text-xs sm:text-sm">
                <div className="flex flex-col items-end">
                  <span className="font-semibold text-ink">
                    {formatINR(row.orderAmount)}
                  </span>
                  {typeof row.commission === 'number' && (
                    <span
                      className={`sv-micro ${
                        row.commissionPaid ? 'text-success' : 'text-warning'
                      }`}
                    >
                      Comm {formatINR(row.commission)} ·{' '}
                      {row.commissionPaid ? 'Paid' : 'Pending'}
                    </span>
                  )}
                </div>
              </td>

              <td className="text-left whitespace-nowrap">
                <Chip tone={row.statusTone}>{row.statusLabel}</Chip>
              </td>

              <td className="text-left whitespace-nowrap">
                {row.screenshotUrl ? (
                  <a
                    href={row.screenshotUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="sv-proof-thumb-link"
                    aria-label={`View order proof for #${row.orderRef}`}
                  >
                    <img
                      src={row.screenshotUrl}
                      alt={`Order #${row.orderRef} proof`}
                      loading="lazy"
                      decoding="async"
                    />
                    <span>View</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  </a>
                ) : (
                  <Chip tone="neutral">No proof</Chip>
                )}
              </td>

              <td className="text-left whitespace-nowrap">
                {row.finalReviewScreenshotUrl ? (
                  <a
                    href={row.finalReviewScreenshotUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    title={row.finalScreenshotLabel || 'Screenshot'}
                    className="sv-proof-thumb-link whitespace-nowrap"
                    aria-label={`View ${row.finalScreenshotLabel || 'Screenshot'} for #${row.orderRef}`}
                  >
                    <img
                      src={row.finalReviewScreenshotUrl}
                      alt={row.finalScreenshotLabel || 'Screenshot'}
                      loading="lazy"
                      decoding="async"
                    />
                    <span>{row.finalScreenshotLabel || 'Screenshot'} · View</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  </a>
                ) : (
                  <span className="sv-micro text-ink-tertiary">—</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

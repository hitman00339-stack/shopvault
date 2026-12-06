import { useEffect, useMemo, useState } from 'react';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { BottomSheet, Button, Card, Chip, Input } from '../ui';
import {
  AVAILABLE_MEDIATORS,
  type Brand,
  type OrderSubmission,
  type Product,
} from '../../data/products';
import {
  fetchAllOrders,
  fetchBrands,
  fetchMediators,
  fetchProducts,
} from '../../lib/api';

export interface ExportSheetProps {
  open: boolean;
  onClose: () => void;
  onExported?: (message: string) => void;
}

function escapeCsvCell(value: string): string {
  const escaped = value.replace(/"/g, '""');
  return `"${escaped}"`;
}

function verificationLabel(status: string): string {
  if (status === 'verified') return 'Verified';
  if (status === 'rejected') return 'Rejected';
  return 'Pending Verification';
}

export function ExportSheet({ open, onClose, onExported }: ExportSheetProps) {
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(min-width: 768px)').matches
      : false,
  );
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [brandFilter, setBrandFilter] = useState('All');
  const [mediatorFilter, setMediatorFilter] = useState('All');

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = () => setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const [brands, setBrands] = useState<Brand[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<OrderSubmission[]>([]);
  const [mediators, setMediators] = useState<string[]>([...AVAILABLE_MEDIATORS]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    Promise.all([
      fetchBrands().catch(() => []),
      fetchProducts().catch(() => []),
      fetchAllOrders().catch(() => []),
      fetchMediators().catch(() => []),
    ]).then(([b, p, o, m]) => {
      if (!active) return;
      setBrands(b);
      setProducts(p);
      setOrders(o);
      const dynamic = m.map((item) => item.name);
      setMediators(Array.from(new Set([...AVAILABLE_MEDIATORS, ...dynamic])));
    });
    return () => {
      active = false;
    };
  }, [open]);

  const brandById = useMemo(
    () => new Map(brands.map((b) => [b.id, b.name])),
    [brands],
  );
  const productById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products],
  );

  const exportRows = useMemo(() => {
    return orders
      .map((order) => {
        const product = productById.get(order.productId);
        const brandId = product?.brandId ?? '';
        const brandName = brandById.get(brandId) ?? 'Unassigned Brand';
        return {
          order,
          productName: product?.name ?? 'Shop Product',
          brandId,
          brandName,
        };
      })
      .filter((row) => {
        if (brandFilter !== 'All' && row.brandId !== brandFilter) return false;
        if (mediatorFilter !== 'All' && row.order.mediatorName !== mediatorFilter)
          return false;
        if (startDate && row.order.orderDate < startDate) return false;
        if (endDate && row.order.orderDate > endDate) return false;
        return true;
      });
  }, [orders, productById, brandById, brandFilter, mediatorFilter, startDate, endDate]);

  const handleDownloadCsv = () => {
    const headers = [
      'Brand Name',
      'Product Name',
      'Order ID',
      'Mediator Name',
      'Verification Status',
      'Date',
      'User Review Text',
    ];
    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...exportRows.map(({ order, brandName, productName }) =>
        [
          brandName,
          productName,
          order.orderId,
          order.mediatorName,
          verificationLabel(order.mediatorVerification.status),
          order.orderDate,
          order.userReviewText || '',
        ]
          .map(escapeCsvCell)
          .join(','),
      ),
    ];

    const blob = new Blob([lines.join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'shapvault-orders-export.csv';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);

    onExported?.(`Downloaded CSV (${exportRows.length} orders).`);
    onClose();
  };

  const handleDownloadPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    doc.setFontSize(16);
    doc.text('ShapVault — Verified Order Export', 40, 42);

    doc.setFontSize(10);
    const brandLabel =
      brandFilter === 'All' ? 'All Brands' : (brandById.get(brandFilter) ?? 'Selected Brand');
    const dateLabel =
      startDate || endDate
        ? `${startDate || 'Start'} to ${endDate || 'Present'}`
        : 'All dates';
    doc.text(
      `Generated: ${new Date().toISOString().slice(0, 10)}   |   Brand: ${brandLabel}   |   Mediator: ${mediatorFilter}   |   Range: ${dateLabel}`,
      40,
      60,
    );

    const body = exportRows.map(({ order, brandName, productName }) => [
      brandName,
      productName,
      order.orderId,
      order.mediatorName,
      verificationLabel(order.mediatorVerification.status),
      order.orderDate,
      order.userReviewText || '-',
    ]);

    autoTable(doc, {
      startY: 76,
      head: [
        [
          'Brand Name',
          'Product Name',
          'Order ID',
          'Mediator Name',
          'Verification Status',
          'Date',
          'User Review Text',
        ],
      ],
      body,
      styles: { fontSize: 8.5, cellPadding: 5, overflow: 'linebreak' },
      headStyles: { fillColor: [26, 127, 75], textColor: 255 },
      columnStyles: {
        0: { cellWidth: 70 },
        1: { cellWidth: 140 },
        2: { cellWidth: 95 },
        3: { cellWidth: 85 },
        4: { cellWidth: 85 },
        5: { cellWidth: 65 },
        6: { cellWidth: 'auto' },
      },
    });

    doc.save('shapvault-orders-export.pdf');
    onExported?.(`Downloaded PDF (${exportRows.length} orders).`);
    onClose();
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Export Center"
      variant={isDesktop ? 'modal' : 'sheet'}
    >
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            type="date"
            label="Start date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
          <Input
            type="date"
            label="End date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sv-input-wrap">
            <label htmlFor="sv-export-brand" className="sv-label text-ink">
              Brand filter
            </label>
            <select
              id="sv-export-brand"
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value)}
              className="sv-select"
            >
              <option value="All">All Brands</option>
              {brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div className="sv-input-wrap">
            <label htmlFor="sv-export-mediator" className="sv-label text-ink">
              Mediator filter
            </label>
            <select
              id="sv-export-mediator"
              value={mediatorFilter}
              onChange={(e) => setMediatorFilter(e.target.value)}
              className="sv-select"
            >
              <option value="All">All Mediators</option>
              {mediators.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </div>

        <Card className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Download className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
            <span className="sv-label text-ink">Ready to export</span>
          </div>
          <Chip tone={exportRows.length > 0 ? 'success' : 'neutral'}>
            {exportRows.length} matching orders
          </Chip>
        </Card>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Button
            variant="primary"
            fullWidth
            leftIcon={<FileSpreadsheet className="w-4 h-4" />}
            disabled={exportRows.length === 0}
            onClick={handleDownloadCsv}
          >
            Download CSV
          </Button>
          <Button
            variant="primary"
            fullWidth
            leftIcon={<FileText className="w-4 h-4" />}
            disabled={exportRows.length === 0}
            onClick={handleDownloadPdf}
          >
            Download PDF
          </Button>
        </div>
      </div>
    </BottomSheet>
  );
}

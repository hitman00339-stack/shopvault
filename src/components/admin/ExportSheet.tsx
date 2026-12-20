import { useEffect, useMemo, useState } from 'react';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { BottomSheet, Button, Card, Chip, Input } from '../ui';
import type { Brand, OrderSubmission, Product } from '../../data/products';
import {
  fetchAllOrders,
  fetchBrands,
  fetchMediators,
  fetchProducts,
} from '../../lib/api';
import {
  calculateOrderFinances,
  formatINR,
  resolveOrderDisplayProduct,
} from '../../lib/utils';

export interface ExportSheetProps {
  open: boolean;
  onClose: () => void;
  onExported?: (message: string) => void;
}

type PayoutFilter = 'All' | 'PAID' | 'UNPAID';

function escapeCsvCell(value: string): string {
  const escaped = value.replace(/"/g, '""');
  return `"${escaped}"`;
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
  const [sellerStatusFilter, setSellerStatusFilter] = useState<PayoutFilter>('All');
  const [userPayoutFilter, setUserPayoutFilter] = useState<PayoutFilter>('All');
  const [mediatorPayoutFilter, setMediatorPayoutFilter] =
    useState<PayoutFilter>('All');

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = () => setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const [brands, setBrands] = useState<Brand[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<OrderSubmission[]>([]);
  const [mediators, setMediators] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    Promise.all([
      fetchBrands().catch(() => []),
      fetchProducts({ take: 100 }).catch(() => []),
      fetchAllOrders({ take: 100 }).catch(() => []),
      fetchMediators().catch(() => []),
    ]).then(([b, p, o, m]) => {
      if (!active) return;
      setBrands(b);
      setProducts(p);
      setOrders(o);
      setMediators(Array.from(new Set(m.map((item) => item.name))));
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
        const product =
          productById.get(order.productId) ??
          (order.product?.id ? (order.product as Product) : undefined);
        const brandId = product?.brandId ?? order.product?.brand?.id ?? '';
        const { productName, brandName: resolvedBrand } =
          resolveOrderDisplayProduct(
            order,
            product,
            brandId ? { name: brandById.get(brandId) } : undefined,
          );
        const brandName = resolvedBrand || '—';
        const mediatorPayout = order.mediatorCommission ?? 0;
        const { adminProfit: adminCommission } = calculateOrderFinances(
          order,
          product,
          mediatorPayout,
        );
        const sellerStatus: 'PAID' | 'UNPAID' =
          order.sellerPaymentStatus === 'PAID' || order.amountReceived
            ? 'PAID'
            : 'UNPAID';
        const userStatus: 'PAID' | 'UNPAID' =
          order.userPayoutStatus === 'PAID' ||
          order.payoutStatus === 'PAID_TO_USER'
            ? 'PAID'
            : 'UNPAID';
        const mediatorStatus: 'PAID' | 'UNPAID' =
          order.mediatorPayoutStatus === 'PAID' ||
          order.payoutStatus === 'COMMISSION_PAID'
            ? 'PAID'
            : 'UNPAID';

        return {
          order,
          productName,
          brandId,
          brandName,
          adminCommission,
          sellerStatus,
          userStatus,
          mediatorStatus,
        };
      })
      .filter((row) => {
        if (brandFilter !== 'All' && row.brandId !== brandFilter) return false;
        if (mediatorFilter !== 'All' && row.order.mediatorName !== mediatorFilter)
          return false;
        if (startDate && row.order.orderDate < startDate) return false;
        if (endDate && row.order.orderDate > endDate) return false;
        if (
          sellerStatusFilter !== 'All' &&
          row.sellerStatus !== sellerStatusFilter
        )
          return false;
        if (userPayoutFilter !== 'All' && row.userStatus !== userPayoutFilter)
          return false;
        if (
          mediatorPayoutFilter !== 'All' &&
          row.mediatorStatus !== mediatorPayoutFilter
        )
          return false;
        return true;
      });
  }, [
    orders,
    productById,
    brandById,
    brandFilter,
    mediatorFilter,
    startDate,
    endDate,
    sellerStatusFilter,
    userPayoutFilter,
    mediatorPayoutFilter,
  ]);

  const handleDownloadCsv = () => {
    const headers = [
      'Order Date',
      'Order Number',
      'Order Amount',
      'Product Name',
      'Reviewer Name',
      'Commission',
      'Review Link',
      'Seller Payment Status',
    ];
    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...exportRows.map(({ order, productName, adminCommission, sellerStatus }) =>
        [
          order.orderDate,
          order.orderId || order.id,
          String(order.orderAmount),
          productName,
          order.forUserName || order.reviewerProfileName || 'Shopper',
          String(adminCommission),
          order.reviewLink || '',
          sellerStatus,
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
    anchor.download = 'shopvault-orders-export.csv';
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
    doc.text('ShopVault — Financial & Order Export', 40, 42);

    doc.setFontSize(10);
    const brandLabel =
      brandFilter === 'All'
        ? 'All Brands'
        : (brandById.get(brandFilter) ?? 'Selected Brand');
    const dateLabel =
      startDate || endDate
        ? `${startDate || 'Start'} to ${endDate || 'Present'}`
        : 'All dates';
    doc.text(
      `Generated: ${new Date().toISOString().slice(0, 10)}   |   Brand: ${brandLabel}   |   Mediator: ${mediatorFilter}   |   Range: ${dateLabel}`,
      40,
      60,
    );

    const body = exportRows.map(
      ({ order, productName, adminCommission, sellerStatus }) => [
        order.orderDate,
        order.orderId || order.id.slice(-6),
        formatINR(order.orderAmount),
        productName,
        order.forUserName || order.reviewerProfileName || 'Shopper',
        formatINR(adminCommission),
        order.reviewLink || '-',
        sellerStatus,
      ],
    );

    autoTable(doc, {
      startY: 76,
      head: [
        [
          'Order Date',
          'Order Number',
          'Order Amount',
          'Product Name',
          'Reviewer Name',
          'Admin Cut',
          'Review Link',
          'Seller Payment',
        ],
      ],
      body,
      styles: { fontSize: 8.5, cellPadding: 5, overflow: 'linebreak' },
      headStyles: { fillColor: [26, 127, 75], textColor: 255 },
    });

    doc.save('shopvault-orders-export.pdf');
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

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sv-input-wrap">
            <label htmlFor="sv-export-seller-status" className="sv-label text-ink">
              Seller Payment Status
            </label>
            <select
              id="sv-export-seller-status"
              value={sellerStatusFilter}
              onChange={(e) =>
                setSellerStatusFilter(e.target.value as PayoutFilter)
              }
              className="sv-select"
            >
              <option value="All">All</option>
              <option value="PAID">Paid</option>
              <option value="UNPAID">Unpaid</option>
            </select>
          </div>

          <div className="sv-input-wrap">
            <label htmlFor="sv-export-user-payout" className="sv-label text-ink">
              User Payout Status
            </label>
            <select
              id="sv-export-user-payout"
              value={userPayoutFilter}
              onChange={(e) =>
                setUserPayoutFilter(e.target.value as PayoutFilter)
              }
              className="sv-select"
            >
              <option value="All">All</option>
              <option value="PAID">Paid</option>
              <option value="UNPAID">Unpaid</option>
            </select>
          </div>

          <div className="sv-input-wrap">
            <label htmlFor="sv-export-med-payout" className="sv-label text-ink">
              Mediator Payout Status
            </label>
            <select
              id="sv-export-med-payout"
              value={mediatorPayoutFilter}
              onChange={(e) =>
                setMediatorPayoutFilter(e.target.value as PayoutFilter)
              }
              className="sv-select"
            >
              <option value="All">All</option>
              <option value="PAID">Paid</option>
              <option value="UNPAID">Unpaid</option>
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

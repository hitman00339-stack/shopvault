import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Pencil,
  Plus,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import {
  Button,
  Card,
  Chip,
  ConfirmSheet,
  EmptyState,
  Input,
  Skeleton,
  Table,
  Toast,
  type TableColumn,
} from '../../components/ui';
import {
  createCategory,
  deleteCategory,
  fetchCategories,
  updateCategory,
  type ProductCategoryRecord,
} from '../../lib/api';
import { queryKeys } from '../../lib/queryClient';

export function CategoriesPage() {
  const queryClient = useQueryClient();
  const [newName, setNewName] = useState('');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | undefined>();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] =
    useState<ProductCategoryRecord | null>(null);

  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');

  const {
    data: categories = [],
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: queryKeys.adminCategories,
    queryFn: () => fetchCategories({ includeInactive: true }),
    staleTime: 60 * 1000,
  });

  const notify = (msg: string, tone: 'success' | 'danger' = 'success') => {
    setToastTone(tone);
    setToast(msg);
  };

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (trimmed.length < 2 || trimmed.length > 60) {
      setAddError('Category name must be between 2 and 60 characters.');
      return;
    }
    setAddError(undefined);
    setAdding(true);
    try {
      const created = await createCategory({ name: trimmed });
      setNewName('');
      notify(`Added category "${created.name}".`, 'success');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to create category.';
      setAddError(msg);
      notify(msg, 'danger');
    } finally {
      setAdding(false);
    }
  };

  const handleSaveRename = async (cat: ProductCategoryRecord) => {
    const trimmed = editingName.trim();
    if (trimmed.length < 2 || trimmed.length > 60) {
      notify('Category name must be between 2 and 60 characters.', 'danger');
      return;
    }
    setBusyId(cat.id);
    try {
      await updateCategory(cat.id, { name: trimmed });
      setEditingId(null);
      notify(`Renamed to "${trimmed}".`, 'success');
    } catch (err) {
      notify(
        err instanceof Error ? err.message : 'Failed to rename category.',
        'danger',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleActive = async (cat: ProductCategoryRecord) => {
    setBusyId(cat.id);
    try {
      const updated = await updateCategory(cat.id, { isActive: !cat.isActive });
      notify(
        `"${updated.name}" is now ${updated.isActive ? 'active' : 'hidden'}.`,
        'success',
      );
    } catch (err) {
      notify(
        err instanceof Error ? err.message : 'Failed to update category.',
        'danger',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleMove = async (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= categories.length) return;
    const current = categories[index];
    const swap = categories[targetIdx];
    setBusyId(current.id);
    try {
      await Promise.all([
        updateCategory(current.id, { sortOrder: targetIdx }),
        updateCategory(swap.id, { sortOrder: index }),
      ]);
      void queryClient.invalidateQueries({ queryKey: queryKeys.adminCategories });
      void queryClient.invalidateQueries({ queryKey: queryKeys.categories });
    } catch (err) {
      notify(
        err instanceof Error ? err.message : 'Failed to reorder categories.',
        'danger',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async (cat: ProductCategoryRecord) => {
    setBusyId(cat.id);
    try {
      const hasProducts = (cat.productCount ?? 0) > 0;
      const res = await deleteCategory(cat.id, {
        reassignToOther: hasProducts,
      });
      notify(
        res.reassignedCount > 0
          ? `Deleted "${cat.name}" and reassigned ${res.reassignedCount} product(s) to "Other".`
          : `Deleted "${cat.name}".`,
        'success',
      );
    } catch (err) {
      notify(
        err instanceof Error ? err.message : 'Failed to delete category.',
        'danger',
      );
    } finally {
      setBusyId(null);
    }
  };

  const columns: TableColumn<ProductCategoryRecord>[] = [
    {
      key: 'name',
      header: 'Category',
      align: 'left',
      render: (row) => {
        if (editingId === row.id) {
          return (
            <div className="flex items-center gap-2 min-w-0 max-w-sm">
              <Input
                value={editingName}
                onChange={(e) => setEditingName(e.target.value)}
                aria-label={`Rename ${row.name}`}
              />
              <button
                type="button"
                className="sv-icon-btn shrink-0"
                disabled={busyId === row.id}
                aria-label="Save rename"
                onClick={() => void handleSaveRename(row)}
              >
                <Check className="w-4 h-4 text-success" aria-hidden="true" />
              </button>
              <button
                type="button"
                className="sv-icon-btn shrink-0"
                aria-label="Cancel rename"
                onClick={() => setEditingId(null)}
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          );
        }
        return (
          <div className="flex items-center gap-2 min-w-0">
            <Tag className="w-4 h-4 text-ink-secondary shrink-0" aria-hidden="true" />
            <div className="flex flex-col min-w-0">
              <span className="sv-body font-semibold text-ink truncate">
                {row.name}
              </span>
              <span className="sv-micro text-ink-tertiary truncate">
                /{row.slug}
              </span>
            </div>
          </div>
        );
      },
    },
    {
      key: 'products',
      header: 'Products',
      align: 'right',
      render: (row) => (
        <span className="sv-body text-ink tabular-nums">
          {row.productCount ?? 0}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      align: 'left',
      render: (row) => (
        <button
          type="button"
          role="switch"
          aria-checked={row.isActive}
          disabled={busyId === row.id}
          aria-label={`Toggle ${row.name} active state`}
          onClick={() => void handleToggleActive(row)}
          className="sv-ios-switch-btn"
        >
          <span
            className={`sv-ios-switch-track ${
              row.isActive ? 'sv-ios-switch-track--on' : ''
            }`.trim()}
            aria-hidden="true"
          >
            <span className="sv-ios-switch-thumb" />
          </span>
          <span
            className={`sv-label font-medium ${
              row.isActive ? 'text-success' : 'text-ink-secondary'
            }`}
          >
            {row.isActive ? 'Active' : 'Hidden'}
          </span>
        </button>
      ),
    },
    {
      key: 'order',
      header: 'Order',
      align: 'right',
      render: (row) => {
        const idx = categories.findIndex((c) => c.id === row.id);
        return (
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              className="sv-icon-btn"
              disabled={idx <= 0 || busyId === row.id}
              aria-label={`Move ${row.name} up`}
              onClick={() => void handleMove(idx, -1)}
            >
              <ArrowUp className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="sv-icon-btn"
              disabled={idx < 0 || idx === categories.length - 1 || busyId === row.id}
              aria-label={`Move ${row.name} down`}
              onClick={() => void handleMove(idx, 1)}
            >
              <ArrowDown className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div className="inline-flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            leftIcon={<Pencil className="w-4 h-4" aria-hidden="true" />}
            onClick={() => {
              setEditingId(row.id);
              setEditingName(row.name);
            }}
          >
            Rename
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-danger"
            disabled={
              row.name.toLowerCase() === 'other' && (row.productCount ?? 0) > 0
            }
            leftIcon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
            onClick={() => setDeleteTarget(row)}
          >
            Delete
          </Button>
        </div>
      ),
    },
  ];

  return (
    <AppShell variant="admin" title="Categories">
      <div className="flex flex-col gap-5">
        <header className="flex flex-col gap-1">
          <h1 className="sv-h1 text-ink">Categories</h1>
          <p className="sv-body text-ink-secondary m-0">
            Manage dynamic product categories shown across Discover, Mediator Shop, Fixed Catalog, and Add Product forms.
          </p>
        </header>

        <Card className="p-4 flex flex-col gap-3">
          <h2 className="sv-h2 text-ink">Add Category</h2>
          <form
            onSubmit={handleAdd}
            noValidate
            className="flex flex-col sm:flex-row sm:items-start gap-3"
          >
            <div className="flex-1 min-w-0">
              <Input
                label="Category name"
                value={newName}
                maxLength={60}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Audio & Earbuds, Gift Hampers..."
                error={addError}
                required
              />
            </div>
            <div className="sm:pt-6 shrink-0">
              <Button
                type="submit"
                variant="primary"
                size="lg"
                loading={adding}
                disabled={adding}
                leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
                className="w-full sm:w-auto"
              >
                {adding ? 'Adding...' : 'Add Category'}
              </Button>
            </div>
          </form>
        </Card>

        {isLoading ? (
          <div className="flex flex-col gap-3" aria-busy="true">
            {[0, 1, 2, 3].map((i) => (
              <Card key={i} className="p-4 flex flex-col gap-2">
                <Skeleton variant="heading" />
                <Skeleton variant="text" />
              </Card>
            ))}
          </div>
        ) : isError ? (
          <EmptyState
            title="Unable to load categories"
            description={
              error instanceof Error
                ? error.message
                : 'Could not reach the server.'
            }
            action={{ label: 'Retry', onClick: () => void refetch() }}
          />
        ) : categories.length === 0 ? (
          <EmptyState
            title="No categories yet"
            description="Create your first category above to organize ShopVault products."
          />
        ) : (
          <>
            <Table
              ariaLabel="Product categories"
              columns={columns}
              rows={categories}
              keyExtractor={(c) => c.id}
            />

            <div className="sv-mobile-cards">
              {categories.map((row, idx) => (
                <Card key={row.id} className="p-4 flex flex-col gap-3">
                  {editingId === row.id ? (
                    <div className="flex flex-col gap-2">
                      <Input
                        label="Rename category"
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                      />
                      <div className="sv-mobile-action-row">
                        <Button
                          variant="primary"
                          loading={busyId === row.id}
                          onClick={() => void handleSaveRename(row)}
                        >
                          Save
                        </Button>
                        <Button
                          variant="ghost"
                          onClick={() => setEditingId(null)}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-col gap-0.5 min-w-0">
                          <span className="sv-body font-semibold text-ink truncate">
                            {row.name}
                          </span>
                          <span className="sv-micro text-ink-tertiary">
                            /{row.slug} · {row.productCount ?? 0} product(s)
                          </span>
                        </div>
                        <Chip tone={row.isActive ? 'success' : 'neutral'}>
                          {row.isActive ? 'Active' : 'Hidden'}
                        </Chip>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-line">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={row.isActive}
                          disabled={busyId === row.id}
                          onClick={() => void handleToggleActive(row)}
                          className="sv-ios-switch-btn"
                        >
                          <span
                            className={`sv-ios-switch-track ${
                              row.isActive ? 'sv-ios-switch-track--on' : ''
                            }`.trim()}
                            aria-hidden="true"
                          >
                            <span className="sv-ios-switch-thumb" />
                          </span>
                          <span className="sv-label text-ink-secondary">
                            {row.isActive ? 'Visible' : 'Hidden'}
                          </span>
                        </button>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            className="sv-icon-btn"
                            disabled={idx === 0 || busyId === row.id}
                            aria-label={`Move ${row.name} up`}
                            onClick={() => void handleMove(idx, -1)}
                          >
                            <ArrowUp className="w-4 h-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="sv-icon-btn"
                            disabled={
                              idx === categories.length - 1 || busyId === row.id
                            }
                            aria-label={`Move ${row.name} down`}
                            onClick={() => void handleMove(idx, 1)}
                          >
                            <ArrowDown className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <div className="sv-mobile-action-row pt-2 border-t border-line">
                        <Button
                          variant="secondary"
                          leftIcon={<Pencil className="w-4 h-4" aria-hidden="true" />}
                          onClick={() => {
                            setEditingId(row.id);
                            setEditingName(row.name);
                          }}
                        >
                          Rename
                        </Button>
                        <Button
                          variant="danger"
                          disabled={
                            row.name.toLowerCase() === 'other' &&
                            (row.productCount ?? 0) > 0
                          }
                          leftIcon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
                          onClick={() => setDeleteTarget(row)}
                        >
                          Delete
                        </Button>
                      </div>
                    </>
                  )}
                </Card>
              ))}
            </div>
          </>
        )}
      </div>

      <ConfirmSheet
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete category"
        targetLabel={deleteTarget ? deleteTarget.name : ''}
        consequence={
          deleteTarget && (deleteTarget.productCount ?? 0) > 0
            ? `${deleteTarget.productCount} product(s) currently use "${deleteTarget.name}". Confirming will safely reassign them to "Other" before deleting.`
            : 'This category has no assigned products and will be removed permanently.'
        }
        confirmLabel={
          deleteTarget && (deleteTarget.productCount ?? 0) > 0
            ? 'Reassign & Delete'
            : 'Confirm delete'
        }
        onConfirm={() => {
          if (deleteTarget) void handleConfirmDelete(deleteTarget);
        }}
      />

      <Toast
        message={toast}
        tone={toastTone}
        onDismiss={() => setToast(null)}
      />
    </AppShell>
  );
}

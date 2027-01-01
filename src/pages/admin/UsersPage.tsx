import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  MoreVertical,
  XCircle,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { MediatorDetailModal } from '../../components/admin/MediatorDetailModal';
import {
  Avatar,
  BottomSheet,
  Button,
  Card,
  Chip,
  ConfirmSheet,
  EmptyState,
  Input,
  Skeleton,
  Table,
  Toast,
  type ChipTone,
  type TableColumn,
} from '../../components/ui';
import type {
  AdminUserRecord,
  UserStanding,
} from '../../data/admin';
import type { MediatorProfile, MediatorStatus } from '../../data/mediator';
import {
  fetchAllUsers,
  fetchUserMediators,
  updateMediatorStatus,
} from '../../lib/api';
import { formatINR, sortMediatorsKaleenFirst } from '../../lib/utils';

type UserFilter = 'All' | 'Pending Mediators' | UserStanding;
const FILTERS: UserFilter[] = [
  'All',
  'Pending Mediators',
  'Active',
  'Suspended',
  'Pending',
];

function standingTone(status: UserStanding): ChipTone {
  switch (status) {
    case 'Active':
      return 'success';
    case 'Suspended':
      return 'danger';
    case 'Pending':
      return 'warning';
  }
}

function mediatorTone(status: MediatorStatus): ChipTone {
  switch (status) {
    case 'approved':
      return 'success';
    case 'pending':
      return 'warning';
    case 'rejected':
      return 'danger';
  }
}

export function UsersPage() {
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [mediators, setMediators] = useState<MediatorProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<UserFilter>('All');
  const [mobileMenuUser, setMobileMenuUser] = useState<AdminUserRecord | null>(
    null,
  );
  const [inspectUser, setInspectUser] = useState<{
    user: AdminUserRecord;
    mode: 'view' | 'edit';
  } | null>(null);
  const [editRole, setEditRole] = useState<'User' | 'Mediator'>('User');
  const [suspendTarget, setSuspendTarget] = useState<AdminUserRecord | null>(
    null,
  );
  const [selectedMediatorSummary, setSelectedMediatorSummary] = useState<{
    id: string;
    name: string;
    email?: string;
    phone?: string;
    statusLabel?: string;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const isMediatorAccount = (u: AdminUserRecord) =>
    u.role === 'Mediator' ||
    ['PENDING', 'APPROVED', 'REJECTED'].includes(
      (u.mediatorStatus ?? '').toUpperCase(),
    );

  const openMediatorModal = (summary: {
    id: string;
    name: string;
    email?: string;
    phone?: string;
    statusLabel?: string;
  }) => {
    setSelectedMediatorSummary(summary);
  };

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchAllUsers().catch(() => []),
      fetchUserMediators().catch(() => []),
    ]).then(([userList, medList]) => {
      if (!active) return;
      setUsers(
        userList.map((u) => {
          const medSt = (u.mediatorStatus ?? '').toUpperCase();
          const roleLabel =
            u.role.toLowerCase() === 'mediator' ? 'Mediator' : 'User';
          const standing: UserStanding =
            medSt === 'PENDING'
              ? 'Pending'
              : medSt === 'REJECTED'
                ? 'Suspended'
                : 'Active';
          return {
            id: u.id,
            name: u.name,
            email: u.email,
            phone: u.phone,
            role: roleLabel,
            mediatorStatus: u.mediatorStatus,
            status: standing,
            dealsCount: u.dealsCount,
            volume: formatINR(u.totalVolume),
          };
        }),
      );
      setMediators(sortMediatorsKaleenFirst(medList));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const pendingMediators = useMemo(
    () => mediators.filter((m) => m.status === 'pending'),
    [mediators],
  );

  const visibleUsers = useMemo(() => {
    if (filter === 'All') return users;
    return users.filter((u) => u.status === filter);
  }, [users, filter]);

  const openEdit = (user: AdminUserRecord) => {
    setEditRole(user.role);
    setInspectUser({ user, mode: 'edit' });
  };

  const handleMediatorDecision = async (
    med: MediatorProfile,
    decision: 'approved' | 'rejected',
  ) => {
    try {
      const updated = await updateMediatorStatus(med.id, decision);
      setMediators((prev) =>
        sortMediatorsKaleenFirst(
          prev.map((m) => (m.id === updated.id ? updated : m)),
        ),
      );
      setUsers((prev) =>
        prev.map((u) =>
          u.id === med.id
            ? {
                ...u,
                role: decision === 'approved' ? 'Mediator' : u.role,
                status: decision === 'approved' ? 'Active' : 'Suspended',
              }
            : u,
        ),
      );
      setToast(
        decision === 'approved'
          ? `${med.name} approved as Mediator.`
          : `${med.name} application rejected.`,
      );
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : 'Failed to update mediator.',
      );
    }
  };

  const columns: TableColumn<AdminUserRecord>[] = [
    {
      key: 'identity',
      header: 'User / Mediator',
      align: 'left',
      render: (row) => {
        const medAccount = isMediatorAccount(row);
        return (
          <div className="flex items-center gap-3 min-w-0">
            <Avatar name={row.name} size="sm" />
            <div className="flex flex-col min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="sv-body font-medium text-ink truncate">
                  {row.name}
                </span>
                {medAccount && (
                  <ChevronRight
                    className="w-3.5 h-3.5 text-ink-tertiary shrink-0"
                    aria-hidden="true"
                  />
                )}
              </div>
              <span className="sv-label text-ink-secondary truncate">
                {row.email}
              </span>
            </div>
          </div>
        );
      },
    },
    {
      key: 'role',
      header: 'Role',
      align: 'left',
      render: (row) => <span className="sv-label text-ink">{row.role}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      align: 'left',
      render: (row) => (
        <Chip tone={standingTone(row.status)}>{row.status}</Chip>
      ),
    },
    {
      key: 'deals',
      header: 'Deals',
      align: 'right',
      render: (row) => <span className="sv-body text-ink">{row.dealsCount}</span>,
    },
    {
      key: 'volume',
      header: 'Volume',
      align: 'right',
      render: (row) => (
        <span className="sv-body font-medium text-ink">{row.volume}</span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div
          className="sv-row-actions sv-glass inline-flex items-center gap-1 rounded-md px-2 py-1 border border-line"
          onClick={(e) => e.stopPropagation()}
        >
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              if (isMediatorAccount(row)) {
                openMediatorModal({
                  id: row.id,
                  name: row.name,
                  email: row.email,
                  phone: row.phone,
                  statusLabel: row.status,
                });
              } else {
                setInspectUser({ user: row, mode: 'view' });
              }
            }}
          >
            {isMediatorAccount(row) ? 'Profile' : 'View'}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => openEdit(row)}>
            Edit
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={row.status === 'Suspended'}
            onClick={() => setSuspendTarget(row)}
          >
            Suspend
          </Button>
        </div>
      ),
    },
  ];

  return (
    <AppShell variant="admin" title="Users & Mediators">
      <div className="flex flex-col gap-8">
        <header className="flex flex-col gap-2">
          <h1 className="sv-h1 text-ink">Users &amp; Mediators</h1>
          <p className="sv-body text-ink-secondary m-0">
            Review pending mediator applications, standing, and account safeguards.
          </p>
        </header>

        {/* Pending Mediators Approval Queue */}
        <section aria-label="Pending Mediators" className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="sv-h2 text-ink">Pending Mediators</h2>
            <Chip tone={pendingMediators.length > 0 ? 'warning' : 'success'}>
              {pendingMediators.length} awaiting review
            </Chip>
          </div>

          {pendingMediators.length === 0 ? (
            <Card className="flex items-center justify-between gap-3">
              <span className="sv-label text-ink-secondary">
                All mediator signups have been reviewed.
              </span>
              <Chip tone="success">Up to date</Chip>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {pendingMediators.map((med) => (
                <Card
                  key={med.id}
                  tappable
                  aria-label={`Inspect mediator ${med.name}`}
                  onClick={() =>
                    openMediatorModal({
                      id: med.id,
                      name: med.name,
                      email: med.email,
                      statusLabel: med.status,
                    })
                  }
                  className="flex flex-col gap-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar name={med.name} size="md" />
                      <div className="flex flex-col min-w-0">
                        <span className="sv-body font-semibold text-ink truncate">
                          {med.name}
                        </span>
                        <span className="sv-label text-ink-secondary truncate">
                          {med.email}
                        </span>
                      </div>
                    </div>
                    <Chip tone={mediatorTone(med.status)}>Pending</Chip>
                  </div>

                  <div className="flex items-center justify-between gap-2 sv-micro text-ink-secondary">
                    <span>Trust score: {med.trustScore}</span>
                    <span>
                      Applied{' '}
                      {new Date(med.joinedAt).toLocaleDateString('en-GB', {
                        day: '2-digit',
                        month: 'short',
                      })}
                    </span>
                  </div>

                  <div
                    className="flex items-center gap-2 pt-2 border-t border-line"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Button
                      variant="primary"
                      size="sm"
                      fullWidth
                      leftIcon={<CheckCircle2 className="w-4 h-4" />}
                      onClick={() => handleMediatorDecision(med, 'approved')}
                    >
                      Approve
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      fullWidth
                      leftIcon={<XCircle className="w-4 h-4" />}
                      onClick={() => handleMediatorDecision(med, 'rejected')}
                    >
                      Reject
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </section>

        {/* Filter Chips */}
        <section aria-label="Account directory" className="flex flex-col gap-4">
          <h2 className="sv-h2 text-ink">Participants directory</h2>
          <div
            role="group"
            aria-label="Filter users by standing"
            className="sv-filter-strip"
          >
            {FILTERS.map((f) => (
              <Button
                key={f}
                variant={filter === f ? 'primary' : 'secondary'}
                size="sm"
                className="rounded-full"
                onClick={() => setFilter(f)}
              >
                {f === 'Pending Mediators'
                  ? `Pending Mediators (${pendingMediators.length})`
                  : f}
              </Button>
            ))}
          </div>

          {loading ? (
            <div className="flex flex-col gap-3" aria-busy="true">
              {[0, 1, 2, 3].map((i) => (
                <Card key={i} className="p-4 flex flex-col gap-2">
                  <Skeleton variant="heading" />
                  <Skeleton variant="text" />
                </Card>
              ))}
            </div>
          ) : filter === 'Pending Mediators' ? (
            pendingMediators.length === 0 ? (
              <EmptyState
                title="No pending mediator applications"
                description="When members apply to become a mediator from their profile, their request appears here for approval."
                action={{ label: 'Show all users', onClick: () => setFilter('All') }}
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {pendingMediators.map((med) => (
                  <Card
                    key={med.id}
                    tappable
                    aria-label={`Inspect mediator ${med.name}`}
                    onClick={() =>
                      openMediatorModal({
                        id: med.id,
                        name: med.name,
                        email: med.email,
                        statusLabel: med.status,
                      })
                    }
                    className="flex flex-col gap-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar name={med.name} size="md" />
                        <div className="flex flex-col min-w-0">
                          <span className="sv-body font-semibold text-ink truncate">
                            {med.name}
                          </span>
                          <span className="sv-label text-ink-secondary truncate">
                            {med.email}
                          </span>
                        </div>
                      </div>
                      <Chip tone={mediatorTone(med.status)}>Pending</Chip>
                    </div>

                    <div
                      className="flex items-center gap-2 pt-2 border-t border-line"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Button
                        variant="primary"
                        size="sm"
                        fullWidth
                        leftIcon={<CheckCircle2 className="w-4 h-4" />}
                        onClick={() => handleMediatorDecision(med, 'approved')}
                      >
                        Approve
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        fullWidth
                        leftIcon={<XCircle className="w-4 h-4" />}
                        onClick={() => handleMediatorDecision(med, 'rejected')}
                      >
                        Reject
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
            )
          ) : visibleUsers.length === 0 ? (
            <EmptyState
              title={`No ${filter.toLowerCase()} accounts`}
              description="No user or mediator accounts match the selected standing filter."
              action={{ label: 'Show all users', onClick: () => setFilter('All') }}
            />
          ) : (
            <>
              <Table
                ariaLabel="Users and mediators directory"
                columns={columns}
                rows={visibleUsers}
                keyExtractor={(row) => row.id}
                onRowClick={(row) => {
                  if (isMediatorAccount(row)) {
                    openMediatorModal({
                      id: row.id,
                      name: row.name,
                      email: row.email,
                      phone: row.phone,
                      statusLabel: row.status,
                    });
                  } else {
                    setInspectUser({ user: row, mode: 'view' });
                  }
                }}
              />

              <div className="sv-mobile-cards">
                {visibleUsers.map((row) => {
                  const medAccount = isMediatorAccount(row);
                  return (
                    <Card
                      key={row.id}
                      tappable={medAccount}
                      aria-label={
                        medAccount
                          ? `Inspect mediator ${row.name}`
                          : undefined
                      }
                      onClick={
                        medAccount
                          ? () =>
                              openMediatorModal({
                                id: row.id,
                                name: row.name,
                                email: row.email,
                                phone: row.phone,
                                statusLabel: row.status,
                              })
                          : undefined
                      }
                      className="flex flex-col gap-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar name={row.name} size="md" />
                          <div className="flex flex-col min-w-0">
                            <span className="sv-body font-medium text-ink truncate">
                              {row.name}
                            </span>
                            <span className="sv-label text-ink-secondary truncate">
                              {row.email}
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          className="sv-icon-btn shrink-0"
                          aria-label={`Actions for ${row.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setMobileMenuUser(row);
                          }}
                        >
                          <MoreVertical className="w-5 h-5" aria-hidden="true" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-line">
                        <div className="flex items-center gap-2">
                          <Chip tone={standingTone(row.status)}>
                            {row.status}
                          </Chip>
                          <span className="sv-label text-ink-secondary">
                            {row.role}
                          </span>
                        </div>
                        <span className="sv-label text-ink inline-flex items-center gap-1">
                          <span>
                            {row.dealsCount} deals · {row.volume}
                          </span>
                          {medAccount && (
                            <ChevronRight
                              className="w-4 h-4 text-ink-tertiary shrink-0"
                              aria-hidden="true"
                            />
                          )}
                        </span>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </>
          )}
        </section>
      </div>

      {/* Mobile Row Overflow Sheet */}
      <BottomSheet
        open={Boolean(mobileMenuUser)}
        onClose={() => setMobileMenuUser(null)}
        title={mobileMenuUser ? mobileMenuUser.name : 'Account actions'}
      >
        {mobileMenuUser && (
          <div className="flex flex-col gap-2">
            <Button
              variant="secondary"
              fullWidth
              onClick={() => {
                const u = mobileMenuUser;
                setMobileMenuUser(null);
                if (isMediatorAccount(u)) {
                  openMediatorModal({
                    id: u.id,
                    name: u.name,
                    email: u.email,
                    phone: u.phone,
                    statusLabel: u.status,
                  });
                } else {
                  setInspectUser({ user: u, mode: 'view' });
                }
              }}
            >
              {isMediatorAccount(mobileMenuUser)
                ? 'Open mediator profile'
                : 'View profile'}
            </Button>
            <Button
              variant="secondary"
              fullWidth
              onClick={() => {
                const u = mobileMenuUser;
                setMobileMenuUser(null);
                openEdit(u);
              }}
            >
              Edit role
            </Button>
            <Button
              variant="danger"
              fullWidth
              disabled={mobileMenuUser.status === 'Suspended'}
              onClick={() => {
                const u = mobileMenuUser;
                setMobileMenuUser(null);
                setSuspendTarget(u);
              }}
            >
              Suspend account
            </Button>
          </div>
        )}
      </BottomSheet>

      {/* View / Edit User Sheet */}
      <BottomSheet
        open={Boolean(inspectUser)}
        onClose={() => setInspectUser(null)}
        title={
          inspectUser?.mode === 'edit' ? 'Edit account role' : 'Account details'
        }
      >
        {inspectUser && (
          <div className="flex flex-col gap-4">
            <Input label="Name" value={inspectUser.user.name} readOnly />
            <Input label="Email" value={inspectUser.user.email} readOnly />
            {inspectUser.mode === 'edit' ? (
              <div className="flex flex-col gap-2">
                <span className="sv-label text-ink">Role assignment</span>
                <div className="flex items-center gap-2">
                  {(['User', 'Mediator'] as const).map((r) => (
                    <Button
                      key={r}
                      variant={editRole === r ? 'primary' : 'secondary'}
                      onClick={() => setEditRole(r)}
                    >
                      {r}
                    </Button>
                  ))}
                </div>
                <div className="pt-2">
                  <Button
                    variant="primary"
                    fullWidth
                    onClick={() => {
                      setUsers((prev) =>
                        prev.map((u) =>
                          u.id === inspectUser.user.id
                            ? { ...u, role: editRole }
                            : u,
                        ),
                      );
                      setInspectUser(null);
                    }}
                  >
                    Save role
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-line">
                <Chip tone={standingTone(inspectUser.user.status)}>
                  {inspectUser.user.status}
                </Chip>
                <span className="sv-label text-ink">
                  {inspectUser.user.dealsCount} deals · {inspectUser.user.volume}
                </span>
              </div>
            )}
          </div>
        )}
      </BottomSheet>

      {/* Two-Step Destructive Confirmation Sheet */}
      <ConfirmSheet
        open={Boolean(suspendTarget)}
        onClose={() => setSuspendTarget(null)}
        title="Suspend account"
        targetLabel={
          suspendTarget
            ? `${suspendTarget.name} (${suspendTarget.email})`
            : ''
        }
        consequence="Suspending this account immediately blocks new deal claims and freezes pending payouts pending admin review."
        confirmLabel="Confirm suspension"
        onConfirm={() => {
          if (!suspendTarget) return;
          setUsers((prev) =>
            prev.map((u) =>
              u.id === suspendTarget.id ? { ...u, status: 'Suspended' } : u,
            ),
          );
        }}
      />

      <MediatorDetailModal
        open={Boolean(selectedMediatorSummary)}
        mediatorId={selectedMediatorSummary?.id ?? null}
        initialSummary={selectedMediatorSummary}
        onClose={() => setSelectedMediatorSummary(null)}
      />

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}

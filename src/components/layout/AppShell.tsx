import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  Bell,
  Briefcase,
  ClipboardList,
  Compass,
  IndianRupee,
  Layers,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Megaphone,
  MessageSquare,
  Moon,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Scale,
  Search,
  Send,
  Settings,
  ShoppingBag,
  Sparkles,
  Sun,
  Tag,
  Truck,
  User,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { Avatar, BottomSheet, Button, Chip, EmptyState, Logo } from '../ui';
import { useAuth } from '../../context/AuthContext';
import { fetchVineAdminList } from '../../lib/vineHubApi';
import {
  fetchAdminOverdueReviews,
  fetchAdminPriceRequests,
  fetchMediatorOverdueReviews,
  fetchMediatorProductsPaginated,
  fetchMyNotifications,
  fetchProductsPaginated,
  markAllNotificationsRead,
  markNotificationRead,
  type InAppNotification,
} from '../../lib/api';
import { queryKeys } from '../../lib/queryClient';
import { useTheme } from '../../lib/theme';

export type PortalVariant = 'user' | 'mediator' | 'admin';

interface NavItem {
  to: string;
  label: string;
  shortLabel: string;
  end?: boolean;
  badgeKey?: 'overdue' | 'requests' | 'fixed' | 'vine';
  icon: ReactNode;
}

const PORTAL_NAV: Record<PortalVariant, NavItem[]> = {
  user: [
    {
      to: '/user/discover',
      label: 'Available Deals',
      shortLabel: 'Shop',
      icon: <Tag className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/user/fixed-store',
      label: 'Fixed Store',
      shortLabel: 'Fixed',
      badgeKey: 'fixed',
      icon: <Sparkles className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/user/orders',
      label: 'Order History',
      shortLabel: 'Orders',
      icon: <ClipboardList className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/user/dashboard',
      label: 'Dashboard',
      shortLabel: 'Dashboard',
      icon: <LayoutDashboard className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/user/deals',
      label: 'My Appeals',
      shortLabel: 'Appeals',
      icon: <Scale className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/user/sellers',
      label: 'Seller Reports',
      shortLabel: 'Sellers',
      icon: <Briefcase className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/user/profile',
      label: 'Rewards & Bank',
      shortLabel: 'Profile',
      icon: <Wallet className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/user/thread',
      label: 'My Queries',
      shortLabel: 'Queries',
      icon: <MessageSquare className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/user/support',
      label: 'Support',
      shortLabel: 'Support',
      icon: <LifeBuoy className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
  ],
  mediator: [
    {
      to: '/mediator/dashboard',
      label: 'Dashboard',
      shortLabel: 'Dashboard',
      icon: <LayoutDashboard className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/mediator/orders',
      label: 'My Orders',
      shortLabel: 'My Orders',
      icon: <ClipboardList className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/mediator/overdue-reviews',
      label: 'Pending Reviews',
      shortLabel: 'Overdue',
      badgeKey: 'overdue',
      icon: <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/mediator/queue',
      label: 'Verify Queue',
      shortLabel: 'Verify Queue',
      icon: <Scale className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/mediator/shop',
      label: 'Place Order · Deals',
      shortLabel: 'Deals',
      icon: <Tag className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/mediator/fixed-store',
      label: 'Fixed Store',
      shortLabel: 'Fixed',
      badgeKey: 'fixed',
      icon: <Sparkles className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/mediator/profile',
      label: 'Profile',
      shortLabel: 'Profile',
      icon: <Wallet className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/mediator/log',
      label: 'Activity Log',
      shortLabel: 'Log',
      icon: <MessageSquare className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/mediator/support',
      label: 'Support',
      shortLabel: 'Support',
      icon: <LifeBuoy className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
  ],
  admin: [
    {
      to: '/admin/dashboard',
      label: 'Dashboard',
      shortLabel: 'Overview',
      icon: <LayoutDashboard className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/admin/dashboard?tab=overdue',
      label: 'Overdue Reviews',
      shortLabel: 'Overdue',
      badgeKey: 'overdue',
      icon: <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/admin/dashboard?tab=requests',
      label: 'Price Requests',
      shortLabel: 'Requests',
      badgeKey: 'requests',
      icon: <Sparkles className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/admin/products',
      label: 'Products',
      shortLabel: 'Products',
      icon: <Package className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/admin/fixed-catalog',
      label: 'Fixed Catalog',
      shortLabel: 'Fixed',
      icon: <Layers className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/admin/vine',
      label: 'Vine Hub',
      shortLabel: 'Vine',
      badgeKey: 'vine',
      icon: <Truck className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/admin/referrals',
      label: 'Referrals',
      shortLabel: 'Referrals',
      icon: <Users className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/admin/commissions',
      label: 'Commissions',
      shortLabel: 'Commissions',
      icon: <IndianRupee className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/admin/brands',
      label: 'Brands',
      shortLabel: 'Brands',
      icon: <Tag className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/admin/categories',
      label: 'Categories',
      shortLabel: 'Categories',
      icon: <Tag className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/admin/users',
      label: 'Users & Mediators',
      shortLabel: 'Users',
      icon: <Users className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/admin/deals',
      label: 'Deals Ledger',
      shortLabel: 'Deals',
      icon: <Briefcase className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/admin/support',
      label: 'Support',
      shortLabel: 'Support',
      icon: <LifeBuoy className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/admin/whatsapp-broadcast',
      label: 'WhatsApp Broadcast',
      shortLabel: 'Broadcast',
      icon: <Megaphone className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/admin/whatsapp-onboarding',
      label: 'WA Onboarding',
      shortLabel: 'Onboard',
      icon: <UserPlus className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/admin/whatsapp-personalized',
      label: 'WA Personalized',
      shortLabel: 'Campaigns',
      icon: <Send className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
    {
      to: '/admin/settings',
      label: 'Settings & Roles',
      shortLabel: 'Settings',
      icon: <Settings className="w-5 h-5 shrink-0" aria-hidden="true" />,
    },
  ],
};

const USER_MOBILE_TABS: NavItem[] = [
  {
    to: '/user/discover',
    label: 'Available Deals',
    shortLabel: 'Shop',
    icon: <Compass className="w-5 h-5 shrink-0" aria-hidden="true" />,
  },
  {
    to: '/user/fixed-store',
    label: 'Fixed Store',
    shortLabel: 'Fixed',
    badgeKey: 'fixed',
    icon: <Sparkles className="w-5 h-5 shrink-0" aria-hidden="true" />,
  },
  {
    to: '/user/orders',
    label: 'Order History',
    shortLabel: 'Orders',
    icon: <ShoppingBag className="w-5 h-5 shrink-0" aria-hidden="true" />,
  },
  {
    to: '/user/dashboard',
    label: 'Dashboard',
    shortLabel: 'Dashboard',
    icon: <LayoutDashboard className="w-5 h-5 shrink-0" aria-hidden="true" />,
  },
  {
    to: '/user/profile',
    label: 'Profile',
    shortLabel: 'Profile',
    icon: <User className="w-5 h-5 shrink-0" aria-hidden="true" />,
  },
];

const MEDIATOR_MOBILE_TABS: NavItem[] = [
  {
    to: '/mediator/dashboard',
    label: 'Dashboard',
    shortLabel: 'Dashboard',
    icon: <LayoutDashboard className="w-5 h-5 shrink-0" aria-hidden="true" />,
  },
  {
    to: '/mediator/orders',
    label: 'My Orders',
    shortLabel: 'Orders',
    icon: <ClipboardList className="w-5 h-5 shrink-0" aria-hidden="true" />,
  },
  {
    to: '/mediator/shop',
    label: 'Place Order · Deals',
    shortLabel: 'Deals',
    icon: <Tag className="w-5 h-5 shrink-0" aria-hidden="true" />,
  },
  {
    to: '/mediator/queue',
    label: 'Verify Queue',
    shortLabel: 'Queue',
    icon: <Scale className="w-5 h-5 shrink-0" aria-hidden="true" />,
  },
  {
    to: '/mediator/profile',
    label: 'Profile',
    shortLabel: 'Profile',
    icon: <User className="w-5 h-5 shrink-0" aria-hidden="true" />,
  },
];

const ADMIN_MOBILE_TABS: NavItem[] = [
  {
    to: '/admin/dashboard',
    label: 'Dashboard',
    shortLabel: 'Overview',
    icon: <LayoutDashboard className="w-5 h-5 shrink-0" aria-hidden="true" />,
  },
  {
    to: '/admin/dashboard?tab=overdue',
    label: 'Overdue Reviews',
    shortLabel: 'Overdue',
    badgeKey: 'overdue',
    icon: <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />,
  },
  {
    to: '/admin/products',
    label: 'Products',
    shortLabel: 'Products',
    icon: <Package className="w-5 h-5 shrink-0" aria-hidden="true" />,
  },
  {
    to: '/admin/deals',
    label: 'Deals Ledger',
    shortLabel: 'Deals',
    icon: <Briefcase className="w-5 h-5 shrink-0" aria-hidden="true" />,
  },
  {
    to: '/admin/users',
    label: 'Users & Mediators',
    shortLabel: 'Users',
    icon: <Users className="w-5 h-5 shrink-0" aria-hidden="true" />,
  },
];

const DEV_PORTAL_TARGETS: Record<PortalVariant, string> = {
  user: '/user/discover',
  mediator: '/mediator/dashboard',
  admin: '/admin/dashboard',
};

export interface AppShellProps {
  variant: PortalVariant;
  title?: string;
  children: ReactNode;
}

export function AppShell({ variant, children }: AppShellProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const shouldReduceMotion = useReducedMotion();
  const { user: session, logout } = useAuth();
  const { theme, toggle } = useTheme();
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const { data: notifications = [], refetch: refetchNotifications } = useQuery({
    queryKey: queryKeys.notifications,
    queryFn: fetchMyNotifications,
    enabled: Boolean(session),
    refetchInterval: 30000,
  });

  const { data: adminOverdueList = [] } = useQuery({
    queryKey: queryKeys.adminOverdueReviews({}),
    queryFn: () => fetchAdminOverdueReviews(),
    enabled:
      Boolean(session) &&
      variant === 'admin' &&
      session?.role === 'admin',
    refetchInterval: 60000,
  });

  const { data: mediatorOverdueList = [] } = useQuery({
    queryKey: queryKeys.mediatorOverdueReviews({}),
    queryFn: () => fetchMediatorOverdueReviews(),
    enabled:
      Boolean(session) &&
      variant === 'mediator' &&
      session?.role === 'mediator',
    refetchInterval: 60000,
  });

  const { data: adminPendingRequests = [] } = useQuery({
    queryKey: queryKeys.adminPriceRequests('PENDING'),
    queryFn: () => fetchAdminPriceRequests({ status: 'PENDING', take: 50 }),
    enabled:
      Boolean(session) &&
      variant === 'admin' &&
      session?.role === 'admin',
    refetchInterval: 60000,
  });

  const { data: vineSummaryData } = useQuery({
    queryKey: ['vine', 'admin', 'summary-badge'],
    queryFn: () => fetchVineAdminList({ mode: 'jwt' }, { limit: 1, skip: 0 }),
    enabled:
      Boolean(session) &&
      variant === 'admin' &&
      session?.role === 'admin',
    staleTime: 60_000,
    retry: 0,
  });

  const { data: fixedStoreCountData } = useQuery({
    queryKey: [
      ...(variant === 'mediator'
        ? queryKeys.mediatorProducts
        : queryKeys.products),
      'fixed-store-count',
    ],
    queryFn: () =>
      variant === 'mediator'
        ? fetchMediatorProductsPaginated({
          page: 1,
          limit: 1,
          catalogType: 'FIXED',
        })
        : fetchProductsPaginated({
          page: 1,
          limit: 1,
          catalogType: 'FIXED',
        }),
    enabled: Boolean(session) && (variant === 'user' || variant === 'mediator'),
    staleTime: 10 * 60 * 1000,
  });

  const overdueBadgeCount =
    variant === 'admin'
      ? adminOverdueList.length
      : variant === 'mediator'
        ? mediatorOverdueList.length
        : 0;
  const requestsBadgeCount =
    variant === 'admin' ? adminPendingRequests.length : 0;
  const vineBadgeCount =
    variant === 'admin'
      ? (vineSummaryData?.counters.sentPendingApproval ?? 0) +
        (vineSummaryData?.counters.inDelivery ?? 0)
      : 0;
  const fixedBadgeCount =
    variant === 'user' || variant === 'mediator'
      ? fixedStoreCountData?.total ?? 0
      : 0;

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  useEffect(() => {
    if (notifOpen && session) {
      void refetchNotifications();
    }
  }, [notifOpen, session, refetchNotifications]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications],
  );

  const handleMarkOneRead = async (item: InAppNotification) => {
    if (!item.isRead) {
      try {
        const updated = await markNotificationRead(item.id);
        queryClient.setQueryData<InAppNotification[]>(
          queryKeys.notifications,
          (prev = []) => prev.map((n) => (n.id === updated.id ? updated : n)),
        );
      } catch {
        // Ignore transient error
      }
    }
    if (variant === 'admin') {
      const upperType = (item.type || '').toUpperCase();
      if (upperType === 'QUOTE_REQUEST') {
        setNotifOpen(false);
        navigate('/admin/dashboard?tab=requests');
      } else if (
        upperType === 'WARNING' ||
        item.title.toLowerCase().includes('overdue')
      ) {
        setNotifOpen(false);
        navigate('/admin/dashboard?tab=overdue');
      } else if (upperType === 'REVIEW') {
        setNotifOpen(false);
        navigate('/admin/dashboard?tab=reviews');
      } else if (upperType === 'ORDER') {
        setNotifOpen(false);
        navigate('/admin/dashboard?tab=overview');
      }
    } else if (variant === 'mediator') {
      const upperType = (item.type || '').toUpperCase();
      if (upperType === 'QUOTE_READY') {
        setNotifOpen(false);
        navigate('/mediator/shop');
      } else if (
        upperType === 'WARNING' ||
        item.title.toLowerCase().includes('overdue')
      ) {
        setNotifOpen(false);
        navigate('/mediator/overdue-reviews');
      }
    } else if (variant === 'user') {
      const upperType = (item.type || '').toUpperCase();
      if (upperType === 'QUOTE_READY') {
        setNotifOpen(false);
        navigate('/user/discover');
      }
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await markAllNotificationsRead();
      queryClient.setQueryData<InAppNotification[]>(
        queryKeys.notifications,
        (prev = []) => prev.map((n) => ({ ...n, isRead: true })),
      );
    } catch {
      // Ignore transient error
    }
  };

  const navItems = PORTAL_NAV[variant];

  const isNavItemActive = (item: NavItem, routerIsActive: boolean): boolean => {
    if (item.to === '/admin/dashboard?tab=overdue') {
      return (
        location.pathname === '/admin/dashboard' &&
        location.search.toLowerCase().includes('tab=overdue')
      );
    }
    if (item.to === '/admin/dashboard?tab=requests') {
      return (
        location.pathname === '/admin/dashboard' &&
        location.search.toLowerCase().includes('tab=requests')
      );
    }
    if (item.to === '/admin/dashboard') {
      return (
        location.pathname === '/admin/dashboard' &&
        !location.search.toLowerCase().includes('tab=overdue') &&
        !location.search.toLowerCase().includes('tab=requests')
      );
    }
    return routerIsActive;
  };

  const bottomTabs = useMemo(() => {
    if (variant === 'user') {
      return USER_MOBILE_TABS;
    }
    if (variant === 'admin') {
      return ADMIN_MOBILE_TABS;
    }
    return MEDIATOR_MOBILE_TABS;
  }, [variant]);

  const themeLabel =
    theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';

  const profileName =
    variant === 'mediator'
      ? (session?.role === 'mediator' ? session.name : 'Mediator')
      : variant === 'admin'
        ? (session?.role === 'admin' ? session.name.toUpperCase() : 'SYSTEM ADMIN')
        : (session?.name ?? 'Member').toUpperCase();
  const profileRole =
    variant === 'mediator'
      ? 'Approved Mediator'
      : variant === 'admin'
        ? 'Administrator'
        : 'Verified Member';

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <div className="sv-shell">
      {/* Desktop (>=1024) Fixed Sidebar / Tablet (768-1023) Collapsible Rail */}
      <aside
        className={`sv-sidebar ${railCollapsed ? 'sv-sidebar--collapsed' : ''}`.trim()}
        aria-label="Primary navigation"
      >
        <div className="flex items-center justify-between gap-2 pb-6">
          <Link
            to="/"
            className="flex items-center gap-3 text-inherit no-underline min-w-0"
            aria-label="ShopVault home"
          >
            <Logo size="md" />
          </Link>

          <div className="flex items-center gap-1 shrink-0">
            {!railCollapsed && (
              <>
                <button
                  type="button"
                  onClick={() => setNotifOpen(true)}
                  className="sv-icon-btn sv-icon-btn--dark sv-notif-btn"
                  aria-label={
                    unreadCount > 0
                      ? `Notifications (${unreadCount} unread)`
                      : 'Notifications'
                  }
                >
                  <Bell className="w-4 h-4" aria-hidden="true" />
                  {unreadCount > 0 && (
                    <span className="sv-notif-badge">
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={toggle}
                  className="sv-icon-btn sv-icon-btn--dark"
                  aria-label={themeLabel}
                >
                  {theme === 'dark' ? (
                    <Sun className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Moon className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setRailCollapsed((v) => !v)}
              className="sv-icon-btn sv-icon-btn--dark sv-tablet-collapse-btn"
              aria-label={
                railCollapsed
                  ? 'Expand navigation rail'
                  : 'Collapse navigation rail'
              }
              aria-expanded={!railCollapsed}
            >
              {railCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        <nav
          className="flex flex-col gap-1 flex-1"
          aria-label={`${variant} portal navigation`}
        >
          {navItems.map((item, idx) => {
            const badgeCount =
              item.badgeKey === 'overdue'
                ? overdueBadgeCount
                : item.badgeKey === 'requests'
                  ? requestsBadgeCount
                  : item.badgeKey === 'vine'
                    ? vineBadgeCount
                    : item.badgeKey === 'fixed'
                      ? fixedBadgeCount
                      : 0;
            return (
              <motion.div
                key={item.to}
                initial={shouldReduceMotion ? false : { opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{
                  duration: 0.22,
                  delay: idx * 0.03,
                  ease: [0.2, 0.8, 0.2, 1],
                }}
              >
                <NavLink
                  to={item.to}
                  end={item.end}
                  title={railCollapsed ? item.label : undefined}
                  className={({ isActive }) =>
                    `sv-sidebar-item ${isNavItemActive(item, isActive)
                      ? 'sv-sidebar-item--active'
                      : ''
                      } ${railCollapsed ? 'justify-center px-0' : ''}`.trim()
                  }
                >
                  <span className="relative inline-flex shrink-0">
                    {item.icon}
                    {railCollapsed && badgeCount > 0 && (
                      <span className="sv-tab-count-badge">
                        {badgeCount > 99 ? '99+' : badgeCount}
                      </span>
                    )}
                  </span>
                  {!railCollapsed && (
                    <>
                      <span className="truncate">{item.label}</span>
                      {badgeCount > 0 && (
                        <span className="sv-nav-count-pill tabular-nums">
                          {badgeCount > 99 ? '99+' : badgeCount}
                        </span>
                      )}
                    </>
                  )}
                </NavLink>
              </motion.div>
            );
          })}
        </nav>

        <div className="flex flex-col gap-3 pt-4 border-t border-line">
          {railCollapsed && (
            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              className="sv-icon-btn sv-icon-btn--dark sv-notif-btn mx-auto"
              aria-label={
                unreadCount > 0
                  ? `Notifications (${unreadCount} unread)`
                  : 'Notifications'
              }
            >
              <Bell className="w-4 h-4" aria-hidden="true" />
              {unreadCount > 0 && (
                <span className="sv-notif-badge">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>
          )}
          {railCollapsed && (
            <button
              type="button"
              onClick={toggle}
              className="sv-icon-btn sv-icon-btn--dark mx-auto"
              aria-label={themeLabel}
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          )}

          {import.meta.env.DEV && !railCollapsed && (
            <label className="flex flex-col gap-1">
              <span className="sv-micro text-ink-tertiary">Dev portal</span>
              <select
                aria-label="Switch portal (dev)"
                value={variant}
                onChange={(e) => {
                  const next = e.target.value as PortalVariant;
                  navigate(DEV_PORTAL_TARGETS[next]);
                }}
                className="sv-dev-select"
              >
                <option value="user">user</option>
                <option value="mediator">mediator</option>
                <option value="admin">admin</option>
              </select>
            </label>
          )}

          {/* Bottom User Profile Glass Card */}
          <div className="sv-sidebar-profile sv-glass flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <Avatar name={profileName} size="sm" />
              {!railCollapsed && (
                <div className="flex flex-col min-w-0">
                  <span className="sv-label font-semibold text-ink truncate">
                    {profileName}
                  </span>
                  <span className="sv-micro text-ink-secondary truncate">
                    {profileRole}
                  </span>
                </div>
              )}
            </div>
            {!railCollapsed && (
              <button
                type="button"
                onClick={handleLogout}
                className="sv-icon-btn sv-icon-btn--dark shrink-0"
                aria-label="Sign out"
                title="Sign out"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex flex-col flex-1 min-w-0">
        {/* Mobile (<768) Sticky Glass Top Bar */}
        <header className="sv-mobile-topbar sv-glass">
          <Link
            to="/"
            className="sv-tap-link gap-2 min-w-0 no-underline text-ink"
            aria-label="ShopVault home"
          >
            <Logo size="sm" />
          </Link>

          <div className="flex items-center gap-2 shrink-0">
            {import.meta.env.DEV && (
              <select
                aria-label="Dev portal switcher"
                value={variant}
                onChange={(e) => {
                  const next = e.target.value as PortalVariant;
                  navigate(DEV_PORTAL_TARGETS[next]);
                }}
                className="sv-dev-select"
              >
                <option value="user">user</option>
                <option value="mediator">mediator</option>
                <option value="admin">admin</option>
              </select>
            )}

            <Link
              to={variant === 'mediator' ? '/mediator/shop' : '/user/discover'}
              className="sv-icon-btn"
              aria-label="Search deals"
            >
              <Search className="w-5 h-5" aria-hidden="true" />
            </Link>

            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              className="sv-icon-btn sv-notif-btn"
              aria-label={
                unreadCount > 0
                  ? `Notifications (${unreadCount} unread)`
                  : 'Notifications'
              }
            >
              <Bell className="w-5 h-5" aria-hidden="true" />
              {unreadCount > 0 && (
                <span className="sv-notif-badge">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={toggle}
              className="sv-icon-btn"
              aria-label={themeLabel}
            >
              {theme === 'dark' ? (
                <Sun className="w-5 h-5" aria-hidden="true" />
              ) : (
                <Moon className="w-5 h-5" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="sv-icon-btn"
              aria-label="Sign out"
            >
              <LogOut className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Page Content */}
        <main className="sv-main">
          <motion.div
            key={location.pathname}
            initial={
              shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 10 }
            }
            animate={shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
            transition={{ duration: 0.24, ease: [0.2, 0.8, 0.2, 1] }}
            className={`sv-main-inner sv-page-enter ${variant === 'user' ? 'sv-main-inner--user' : ''
              }`.trim()}
          >
            {children}
          </motion.div>
        </main>
      </div>

      {/* Mobile (<768) Glass Bottom Tab Bar */}
      <nav className="sv-bottom-bar sv-glass" aria-label="Bottom tab navigation">
        {bottomTabs.map((item) => {
          const badgeCount =
            item.badgeKey === 'overdue'
              ? overdueBadgeCount
              : item.badgeKey === 'fixed'
                ? fixedBadgeCount
                : 0;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `sv-bottom-tab ${isNavItemActive(item, isActive) ? 'sv-bottom-tab--active' : ''
                  }`.trim()
              }
            >
              <span className="relative inline-flex items-center justify-center">
                {item.icon}
                {badgeCount > 0 && (
                  <span className="sv-tab-count-badge tabular-nums">
                    {badgeCount > 99 ? '99+' : badgeCount}
                  </span>
                )}
              </span>
              <span className="truncate max-w-full">{item.shortLabel}</span>
            </NavLink>
          );
        })}
      </nav>

      <BottomSheet
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        title="Notifications"
      >
        <div className="flex flex-col gap-4">
          {unreadCount > 0 && (
            <div className="flex justify-end">
              <Button variant="ghost" size="sm" onClick={handleMarkAllRead}>
                Mark all as read
              </Button>
            </div>
          )}

          {notifications.length === 0 ? (
            <EmptyState
              title="All caught up"
              description="Approval alerts, payout updates, and system messages will appear here."
            />
          ) : (
            <div className="flex flex-col divide-y divide-line">
              {notifications.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleMarkOneRead(item)}
                  className="py-3 first:pt-0 last:pb-0 text-left bg-transparent border-0 cursor-pointer flex flex-col gap-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="sv-body font-semibold text-ink">
                      {item.title}
                    </span>
                    <Chip tone={item.isRead ? 'neutral' : 'success'}>
                      {item.isRead ? 'Read' : 'New'}
                    </Chip>
                  </div>
                  <p className="sv-label text-ink-secondary m-0">
                    {item.message}
                  </p>
                  <span className="sv-micro text-ink-tertiary">
                    {new Date(item.createdAt).toLocaleString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </BottomSheet>
    </div>
  );
}

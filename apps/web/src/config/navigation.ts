import {
  Activity,
  BarChart3,
  Building2,
  Coffee,
  Gift,
  LayoutDashboard,
  QrCode,
  Receipt,
  ScrollText,
  Store,
  Users,
  type LucideIcon,
} from 'lucide-react';
import {
  hasAllPermissions,
  isCashier,
  isManager,
  isOwner,
  isPlatformAdmin,
  Permission,
} from '@/lib/permissions';
import type { TenantMembershipSummary, UserProfile } from '@/types/api';

export interface NavItemConfig {
  href: string;
  labelAr: string;
  labelEn: string;
  icon: LucideIcon;
  exact?: boolean;
  requiredPermissions?: readonly Permission[];
}

export const ADMIN_NAV_ITEMS: readonly NavItemConfig[] = [
  {
    href: '/admin',
    labelAr: 'نظرة عامة على المنصة',
    labelEn: 'Platform Overview',
    icon: LayoutDashboard,
    exact: true,
    requiredPermissions: [Permission.PLATFORM_TENANTS_READ],
  },
  {
    href: '/admin/tenants',
    labelAr: 'المؤسسات (Tenants)',
    labelEn: 'Tenants',
    icon: Building2,
    requiredPermissions: [Permission.PLATFORM_TENANTS_READ],
  },
  {
    href: '/admin/cafes',
    labelAr: 'الكافيهات',
    labelEn: 'Cafes',
    icon: Coffee,
    requiredPermissions: [Permission.PLATFORM_CAFES_READ],
  },
  {
    href: '/admin/branches',
    labelAr: 'الفروع',
    labelEn: 'Branches',
    icon: Store,
    requiredPermissions: [Permission.PLATFORM_BRANCHES_READ],
  },
  {
    href: '/admin/audit-logs',
    labelAr: 'سجل التدقيق',
    labelEn: 'Audit Logs',
    icon: ScrollText,
    requiredPermissions: [Permission.PLATFORM_AUDIT_READ],
  },
];

export const OWNER_NAV_ITEMS: readonly NavItemConfig[] = [
  {
    href: '/dashboard',
    labelAr: 'نظرة عامة',
    labelEn: 'Overview',
    icon: LayoutDashboard,
    exact: true,
    requiredPermissions: [Permission.OWNER_DASHBOARD_READ],
  },
  {
    href: '/dashboard/analytics',
    labelAr: 'التحليلات',
    labelEn: 'Analytics',
    icon: BarChart3,
    requiredPermissions: [Permission.OWNER_ANALYTICS_READ],
  },
  {
    href: '/dashboard/cafes',
    labelAr: 'إدارة الكافيهات',
    labelEn: 'Cafes',
    icon: Coffee,
    requiredPermissions: [Permission.OWNER_DASHBOARD_READ],
  },
  {
    href: '/dashboard/customers',
    labelAr: 'العملاء والعضويات',
    labelEn: 'Customers',
    icon: Users,
  },
  {
    href: '/dashboard/purchases',
    labelAr: 'المشتريات والكاشير',
    labelEn: 'Purchases & POS',
    icon: Receipt,
  },
  {
    href: '/dashboard/loyalty',
    labelAr: 'برنامج الولاء والمكافآت',
    labelEn: 'Loyalty & Rewards',
    icon: Gift,
  },
  {
    href: '/dashboard/qr',
    labelAr: 'إدارة رموز QR',
    labelEn: 'QR Management',
    icon: QrCode,
  },
  {
    href: '/dashboard/branches',
    labelAr: 'الفروع والموظفون',
    labelEn: 'Branches & Staff',
    icon: Store,
    requiredPermissions: [Permission.OWNER_BRANCHES_READ],
  },
  {
    href: '/dashboard/activity',
    labelAr: 'سجل النشاط',
    labelEn: 'Activity Log',
    icon: Activity,
    requiredPermissions: [Permission.OWNER_ACTIVITY_READ],
  },
];

export const MANAGER_NAV_ITEMS: readonly NavItemConfig[] = [
  {
    href: '/manager',
    labelAr: 'لوحة الفرع',
    labelEn: 'Branch Dashboard',
    icon: LayoutDashboard,
    exact: true,
    requiredPermissions: [Permission.MANAGER_DASHBOARD_READ],
  },
  {
    href: '/manager/analytics',
    labelAr: 'تحليلات الفرع',
    labelEn: 'Branch Analytics',
    icon: BarChart3,
    requiredPermissions: [Permission.MANAGER_ANALYTICS_READ],
  },
  {
    href: '/manager/activity',
    labelAr: 'نشاط الفرع',
    labelEn: 'Branch Activity',
    icon: Activity,
    requiredPermissions: [Permission.MANAGER_ACTIVITY_READ],
  },
  {
    href: '/dashboard/purchases',
    labelAr: 'المشتريات والكاشير',
    labelEn: 'Purchases & POS',
    icon: Receipt,
  },
  {
    href: '/dashboard/customers',
    labelAr: 'العملاء والعضويات',
    labelEn: 'Customers',
    icon: Users,
  },
  {
    href: '/dashboard/loyalty',
    labelAr: 'برنامج الولاء والمكافآت',
    labelEn: 'Loyalty & Rewards',
    icon: Gift,
  },
  {
    href: '/dashboard/qr',
    labelAr: 'إدارة رموز QR',
    labelEn: 'QR Management',
    icon: QrCode,
  },
  {
    href: '/dashboard/cafes',
    labelAr: 'الكافيهات',
    labelEn: 'Cafes',
    icon: Coffee,
    exact: true,
  },
  {
    href: '/dashboard/branches',
    labelAr: 'إدارة الفروع',
    labelEn: 'Branches',
    icon: Store,
    exact: true,
  },
];

export const CASHIER_NAV_ITEMS: readonly NavItemConfig[] = [
  {
    href: '/dashboard/purchases',
    labelAr: 'المشتريات والكاشير',
    labelEn: 'Purchases & POS',
    icon: Receipt,
  },
  {
    href: '/dashboard/customers',
    labelAr: 'العملاء والعضويات',
    labelEn: 'Customers',
    icon: Users,
  },
  {
    href: '/dashboard/loyalty',
    labelAr: 'استبدال المكافآت',
    labelEn: 'Rewards & Redeem',
    icon: Gift,
  },
  {
    href: '/dashboard/qr',
    labelAr: 'رموز QR والزيارات',
    labelEn: 'QR & Check-in',
    icon: QrCode,
  },
];

export function filterNavByPermissions(
  items: readonly NavItemConfig[],
  user: Pick<UserProfile, 'platformRole'> | null | undefined,
  activeTenant: TenantMembershipSummary | null | undefined,
): NavItemConfig[] {
  return items.filter((item) => {
    if (!item.requiredPermissions || item.requiredPermissions.length === 0) {
      return true;
    }
    return hasAllPermissions(user, activeTenant, item.requiredPermissions);
  });
}

export function getDashboardNavForUser(
  user: Pick<UserProfile, 'platformRole'> | null | undefined,
  activeTenant: TenantMembershipSummary | null | undefined,
): NavItemConfig[] {
  if (isPlatformAdmin(user) || isOwner(user, activeTenant)) {
    return filterNavByPermissions(OWNER_NAV_ITEMS, user, activeTenant);
  }
  if (isManager(user, activeTenant)) {
    return filterNavByPermissions(MANAGER_NAV_ITEMS, user, activeTenant);
  }
  if (isCashier(user, activeTenant)) {
    return [...CASHIER_NAV_ITEMS];
  }
  return [];
}

import type { Permission, Role } from '../types';

export const ALL_PERMISSION_KEYS: Permission[] = [
  'admin_panel', 'manage_users', 'manage_templates', 'manage_system_settings', 'manage_roles',
  'view_dashboard', 'manage_debt_collection',
  'view_complexes', 'edit_complex_property', 'edit_complex_meetings',
  'edit_complex_insurance', 'edit_complex_levy', 'edit_complex_units',
  'edit_complex_compliance', 'edit_complex_disclosure',
  'edit_complex_admin_fields', 'view_complex_history', 'unlock_meeting_agenda',
  'generate_documents', 'view_debt_flowchart', 'generate_disclosure',
  'view_portfolio_overview', 'view_oncharge_invoices',
  'create_edit_invoices', 'delete_restore_invoices', 'view_fye_schedule',
  'view_reports', 'view_meeting_calendar', 'create_edit_meetings',
  'view_response_library', 'manage_response_library',
  'view_contractors', 'manage_contractors', 'delete_contractors',
  'view_new_business', 'manage_new_business',
];

export const PERMISSION_CATEGORIES: { label: string; keys: Permission[] }[] = [
  {
    label: 'Admin',
    keys: ['admin_panel', 'manage_users', 'manage_roles', 'manage_templates', 'manage_system_settings'],
  },
  {
    label: 'Dashboard',
    keys: ['view_dashboard', 'manage_debt_collection'],
  },
  {
    label: 'Complexes',
    keys: [
      'view_complexes', 'edit_complex_property', 'edit_complex_meetings',
      'edit_complex_insurance', 'edit_complex_levy', 'edit_complex_units',
      'edit_complex_compliance', 'edit_complex_disclosure',
      'edit_complex_admin_fields', 'view_complex_history', 'unlock_meeting_agenda',
    ],
  },
  {
    label: 'Documents',
    keys: ['generate_documents', 'view_debt_flowchart', 'generate_disclosure'],
  },
  {
    label: 'Financial',
    keys: [
      'view_portfolio_overview', 'view_oncharge_invoices',
      'create_edit_invoices', 'delete_restore_invoices', 'view_fye_schedule',
    ],
  },
  {
    label: 'Other Pages',
    keys: [
      'view_reports', 'view_meeting_calendar', 'create_edit_meetings',
      'view_response_library', 'manage_response_library',
      'view_contractors', 'manage_contractors', 'delete_contractors',
      'view_new_business', 'manage_new_business',
    ],
  },
];

export const PERMISSION_LABELS: Record<Permission, string> = {
  admin_panel: 'Access Admin Panel',
  manage_users: 'Manage Users',
  manage_templates: 'Manage Templates',
  manage_system_settings: 'Manage System Settings',
  manage_roles: 'Manage Roles',
  view_dashboard: 'View Dashboard',
  manage_debt_collection: 'Manage Debt Collection Reminders',
  view_complexes: 'View Complexes',
  edit_complex_property: 'Edit Property Details',
  edit_complex_meetings: 'Edit Meeting Settings',
  edit_complex_insurance: 'Edit Insurance',
  edit_complex_levy: 'Edit Levy & Debt',
  edit_complex_units: 'Edit Unit Register',
  edit_complex_compliance: 'Edit Compliance',
  edit_complex_disclosure: 'Edit Disclosure Settings',
  edit_complex_admin_fields: 'Edit Admin-only Fields (fees, GST)',
  view_complex_history: 'View Complex History',
  unlock_meeting_agenda: 'Unlock Meeting Agenda',
  generate_documents: 'Generate Documents',
  view_debt_flowchart: 'View Debt Collection Flowchart',
  generate_disclosure: 'Generate Disclosure & CPL',
  view_portfolio_overview: 'View Portfolio Overview',
  view_oncharge_invoices: 'View On-charge Invoices',
  create_edit_invoices: 'Create & Edit Invoices',
  delete_restore_invoices: 'Delete & Restore Invoices',
  view_fye_schedule: 'View FYE Schedule',
  view_reports: 'View Reports',
  view_meeting_calendar: 'View Meeting Calendar',
  create_edit_meetings: 'Create & Edit Meetings',
  view_response_library: 'View Response Library',
  manage_response_library: 'Manage Response Library',
  view_contractors: 'View Contractors',
  manage_contractors: 'Add & Edit Contractors',
  delete_contractors: 'Delete Contractors',
  view_new_business: 'View New Business',
  manage_new_business: 'Create & Edit New Business Enquiries',
};

const ACCOUNT_MANAGER_PERMISSIONS: Permission[] = [
  'view_dashboard', 'manage_debt_collection',
  'view_complexes', 'edit_complex_property', 'edit_complex_meetings',
  'edit_complex_insurance', 'edit_complex_levy',
  'edit_complex_compliance', 'edit_complex_disclosure',
  'view_complex_history', 'unlock_meeting_agenda',
  'generate_documents', 'generate_disclosure',
  'view_portfolio_overview', 'view_oncharge_invoices',
  'create_edit_invoices', 'view_fye_schedule',
  'view_reports', 'view_meeting_calendar', 'create_edit_meetings',
  'view_response_library',
  'view_contractors', 'manage_contractors',
  'view_new_business', 'manage_new_business',
];

const SUPPORT_PERMISSIONS: Permission[] = [
  'view_dashboard',
  'view_complexes', 'view_complex_history',
  'generate_documents', 'generate_disclosure',
  'view_reports', 'view_meeting_calendar',
  'view_response_library',
  'view_contractors',
  'view_new_business', 'manage_new_business',
];

const ACCOUNTS_PERMISSIONS: Permission[] = [
  'view_dashboard',
  'view_complexes', 'view_complex_history',
  'view_portfolio_overview', 'view_oncharge_invoices',
  'create_edit_invoices', 'delete_restore_invoices', 'view_fye_schedule',
  'view_new_business', 'manage_new_business',
];

export const getFallbackPermissions = (role: string): Set<Permission> => {
  switch (role) {
    case 'admin': return new Set(ALL_PERMISSION_KEYS);
    case 'account_manager': return new Set(ACCOUNT_MANAGER_PERMISSIONS);
    case 'support': return new Set(SUPPORT_PERMISSIONS);
    case 'accounts': return new Set(ACCOUNTS_PERMISSIONS);
    default: return new Set();
  }
};

export const DEFAULT_ROLE_SEEDS: Omit<Role, never>[] = [
  {
    id: 'admin',
    name: 'Admin',
    isSystem: true,
    isManager: true,
    permissions: ALL_PERMISSION_KEYS,
  },
  {
    id: 'account_manager',
    name: 'Account Manager',
    isSystem: true,
    isManager: true,
    permissions: ACCOUNT_MANAGER_PERMISSIONS,
  },
  {
    id: 'support',
    name: 'Support',
    isSystem: true,
    isManager: false,
    permissions: SUPPORT_PERMISSIONS,
  },
  {
    id: 'accounts',
    name: 'Accounts',
    isSystem: true,
    isManager: false,
    permissions: ACCOUNTS_PERMISSIONS,
  },
];


import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  LayoutDashboard, Building2, FileText, LogOut, BarChart3, Settings, HardHat,
  FileSignature, CloudCheck, AlertCircle, Sun, Moon, DollarSign, Receipt,
  MessageSquare, Calendar, ChevronLeft, ChevronRight, Menu, X, BookOpen, TrendingUp, Search, ListChecks
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useData } from '../contexts/DataContext';
import { useTheme } from '../contexts/ThemeContext';
import { useSidebar } from '../contexts/SidebarContext';
import { useDialog } from '../contexts/DialogContext';
import { isCriticalAlert, snoozeChecker, useDashboardManager } from '../utils/dashboardFilter';

const NavGroup: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => {
  const { collapsed } = useSidebar();
  return (
    <div role="group" aria-label={label} className={`pt-2 mt-2 space-y-0.5 ${collapsed ? 'border-t border-pink-800 dark:border-slate-800' : ''}`}>
      {!collapsed && <p className="px-3 text-[12px] font-semibold text-pink-100 dark:text-slate-400">{label}</p>}
      {children}
    </div>
  );
};

const Sidebar: React.FC<{ onSearchOpen: () => void }> = ({ onSearchOpen }) => {
  const { logout, user, isAuthenticated, hasPermission } = useAuth();
  const { loading, syncError, reminders, snoozedAlerts, complexes } = useData();
  const { notice } = useDialog();
  const [manager] = useDashboardManager();
  const { theme, toggleTheme } = useTheme();
  const { collapsed, mobileOpen, toggleCollapsed, closeMobile } = useSidebar();
  const isSnoozed = snoozeChecker(snoozedAlerts);
  const managedIds = new Set(complexes.filter(c => manager === 'all' || c.managerName?.trim().toLowerCase() === manager.trim().toLowerCase()).map(c => c.id));
  const criticalCount = reminders.filter(r => isCriticalAlert(r) && managedIds.has(r.bcId) && !isSnoozed(r)).length;
  const location = useLocation();

  const getNavClass = (path: string) => {
    const isActive = path === '/' ? location.pathname === '/' : location.pathname.startsWith(path);
    const base = `flex items-center gap-3 px-3 py-2.5 lg:py-1.5 text-[15px] rounded-lg transition-colors`;
    const active = `shadow-sm bg-pink-800 dark:bg-pink-600 text-white`;
    const inactive = `text-pink-50 dark:text-slate-300 hover:text-white hover:bg-pink-800/50 dark:hover:bg-slate-800`;
    return `${base} ${isActive ? active : inactive} ${collapsed ? 'justify-center' : ''}`;
  };

  const NavLink: React.FC<{ to: string; icon: React.ReactNode; label: string; badge?: number }> = ({ to, icon, label, badge }) => (
    <Link to={to} className={getNavClass(to)} title={collapsed ? label : undefined} onClick={closeMobile}>
      <span className="flex-shrink-0 relative">
        {icon}
        {badge != null && badge > 0 && collapsed && (
          <span className="absolute -top-1 -right-1 bg-red-600 text-white text-[12px] font-bold rounded-full min-w-[14px] h-[14px] flex items-center justify-center px-0.5">
            {badge > 99 ? '99+' : badge}
          </span>
        )}
      </span>
      {!collapsed && <span className="truncate">{label}</span>}
      {!collapsed && badge != null && badge > 0 && (
        <span className="ml-auto bg-red-600 text-white text-[12px] font-bold rounded-full min-w-[18px] h-[18px] flex items-center justify-center px-1 flex-shrink-0">
          {badge > 99 ? '99+' : badge}
        </span>
      )}
    </Link>
  );

  const sidebarWidth = collapsed ? 'w-[68px]' : 'w-64';

  return (
    <>
      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-30 lg:hidden"
          onClick={closeMobile}
        />
      )}

      {/* Sidebar */}
      <div className={`
        ${sidebarWidth} bg-pink-700 dark:bg-[#1a1a1a] text-white h-screen flex flex-col fixed left-0 top-0
        border-r border-pink-800 dark:border-slate-800 z-40 transition-all duration-300
        ${mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
      `}>
        {/* Header */}
        <div className={`p-4 flex items-center ${collapsed ? 'justify-center' : 'gap-2'}`}>
          {!collapsed && (
            <Building2 className="w-8 h-8 text-white flex-shrink-0" />
          )}
          {!collapsed && (
            <span className="flex flex-col flex-1 min-w-0">
              <span className="text-lg font-bold text-white leading-tight">Property 101</span>
              <span className="text-xs font-normal text-pink-100 dark:text-slate-400">Group Ltd</span>
            </span>
          )}
          {collapsed && <Building2 className="w-7 h-7 text-white" />}
        </div>

        {/* Sync status */}
        {!collapsed && (
          <div className="px-4 pb-2 min-h-[20px]">
            {!isAuthenticated ? (
              <span className="text-[12px] text-pink-100 dark:text-slate-400 font-bold">Offline Mode</span>
            ) : syncError ? (
              <button
                onClick={() => notice({ title: 'Connection problem', message: `The portal cannot reach the database. Check your internet connection, then press F5.\n\nDetails: ${syncError}` })}
                className="flex items-center gap-1.5 text-[12px] text-red-200 dark:text-red-500 font-bold hover:text-red-100 transition-colors"
                title={syncError}
              >
                <AlertCircle size={12} />
                Connection Error
              </button>
            ) : loading ? (
              <span className="flex items-center gap-1.5 text-[12px] text-amber-300 dark:text-amber-400 font-bold">
                <span className="w-2 h-2 bg-amber-300 rounded-full animate-pulse" />
                Syncing...
              </span>
            ) : (
              <span className="flex items-center gap-1.5 text-[12px] text-emerald-200 dark:text-emerald-400 font-bold">
                <CloudCheck size={12} />
                Connected
              </span>
            )}
          </div>
        )}

        {/* Nav */}
        <nav className={`flex-1 ${collapsed ? 'px-2' : 'px-4'} space-y-0.5 mt-1 overflow-y-auto`} style={{ scrollbarWidth: 'thin', scrollbarColor: 'rgba(255,255,255,0.35) transparent' }}>
          <button
            onClick={onSearchOpen}
            title="Search (Ctrl+K)"
            className={`flex items-center gap-3 px-3 py-2.5 lg:py-1.5 rounded-lg transition-colors text-pink-50 dark:text-slate-300 hover:text-white hover:bg-pink-800/50 dark:hover:bg-slate-800 w-full ${collapsed ? 'justify-center' : ''}`}
          >
            <Search size={20} className="flex-shrink-0" />
            {!collapsed && (
              <>
                <span className="flex-1 text-left truncate text-sm">Search…</span>
                <span className="text-[12px] font-mono text-pink-100 dark:text-slate-400 bg-pink-800/50 dark:bg-slate-800 px-1.5 py-0.5 rounded">Ctrl K</span>
              </>
            )}
          </button>
          <NavLink to="/"           icon={<LayoutDashboard size={20} />} label="Dashboard"          badge={criticalCount} />
          <NavLink to="/complexes"    icon={<Building2 size={20} />}       label="Complexes" />
          {hasPermission('view_complexes') && <NavLink to="/missing-details" icon={<ListChecks size={20} />} label="Missing Details" />}
          <NavLink to="/calendar"   icon={<Calendar size={20} />}        label="Meeting Calendar" />

          <NavGroup label="Documents">
            <NavLink to="/document-preparation" icon={<FileText size={20} />} label="Meeting Docs" />
            <NavLink to="/disclosure" icon={<FileSignature size={20} />}   label="Disclosures" />
            <NavLink to="/response-library" icon={<MessageSquare size={20} />} label="Response Library" />
          </NavGroup>

          <NavGroup label="Business">
            <NavLink to="/financial"  icon={<Receipt size={20} />}         label="Financial" />
            <NavLink to="/contractors" icon={<HardHat size={20} />}        label="Contractors" />
            <NavLink to="/new-business" icon={<TrendingUp size={20} />}    label="New Business" />
            <NavLink to="/reports"    icon={<BarChart3 size={20} />}       label="Reports" />
            <NavLink to="/help"       icon={<BookOpen size={20} />}        label="User Guide" />
          </NavGroup>

          {(hasPermission('admin_panel') || hasPermission('view_portfolio_overview')) && (
            <NavGroup label="Administration">
              {hasPermission('view_portfolio_overview') && <NavLink to="/financials" icon={<DollarSign size={20} />} label="Portfolio" />}
              {hasPermission('admin_panel') && <NavLink to="/admin"      icon={<Settings size={20} />}   label="Admin Panel" />}
            </NavGroup>
          )}
        </nav>

        {/* Footer */}
        <div className={`${collapsed ? 'px-2' : 'px-4'} pb-4 border-t border-pink-800 dark:border-slate-800 space-y-2 pt-3`}>
          <div className={collapsed ? 'space-y-2' : 'flex gap-2'}>
            {/* Collapse toggle */}
            <button
              onClick={toggleCollapsed}
              className="hidden lg:flex items-center justify-center gap-2 flex-1 w-full px-2 py-2 bg-pink-800 dark:bg-slate-800 hover:bg-pink-900 dark:hover:bg-slate-700 rounded-lg text-[13px] text-pink-50 dark:text-slate-300 transition-colors"
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? <ChevronRight size={16} /> : <><ChevronLeft size={16} /><span>Collapse</span></>}
            </button>

            {/* Theme toggle */}
            <button
              onClick={toggleTheme}
              className="flex items-center justify-center gap-2 flex-1 w-full px-2 py-2 bg-pink-800 dark:bg-slate-800 hover:bg-pink-900 dark:hover:bg-slate-700 rounded-lg text-[13px] text-pink-50 dark:text-slate-300 transition-colors whitespace-nowrap"
              title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
            >
              {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
              {!collapsed && <span>{theme === 'light' ? 'Dark mode' : 'Light mode'}</span>}
            </button>
          </div>

          {/* User info */}
          {!collapsed && (
            <div className="flex items-center gap-3 px-2">
              <div className="w-8 h-8 rounded-full bg-pink-800 dark:bg-slate-700 flex items-center justify-center font-bold text-white border border-pink-900 dark:border-slate-600 flex-shrink-0">
                {user?.name.charAt(0)}
              </div>
              <div className="overflow-hidden flex-1 min-w-0">
                <p className="text-sm font-medium truncate">{user?.name}</p>
                <p className="text-xs text-pink-100 dark:text-slate-400 truncate capitalize">{user?.role}</p>
              </div>
            </div>
          )}
          {collapsed && (
            <div className="flex justify-center">
              <div className="w-8 h-8 rounded-full bg-pink-800 dark:bg-slate-700 flex items-center justify-center font-bold text-white border border-pink-900 dark:border-slate-600" title={user?.name}>
                {user?.name.charAt(0)}
              </div>
            </div>
          )}

          <button
            onClick={logout}
            className={`flex items-center w-full px-3 py-2 text-left text-pink-100 dark:text-red-400 hover:bg-pink-800 dark:hover:bg-slate-800 rounded-lg transition-colors text-sm ${collapsed ? 'justify-center' : 'gap-3'}`}
            title={collapsed ? 'Sign out' : undefined}
          >
            <LogOut size={16} />
            {!collapsed && <span>Sign Out</span>}
          </button>
        </div>
      </div>
    </>
  );
};

export default Sidebar;

import { useState, type ReactNode } from 'react';
import {
  Bell,
  LogOut,
  Menu,
  X,
  UserCog,
  CheckCheck,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { ASSETS } from '../lib/assets';
import type { AuthSessionUser, NotificationRecord } from '../types/campus';

export interface NavItem {
  id: string;
  label: string;
  icon: ReactNode;
}

export interface NotificationItem extends NotificationRecord {
  is_read: boolean;
}

interface AppShellProps {
  session: AuthSessionUser;
  navItems: NavItem[];
  activeRoute: string;
  onNavigate: (route: string) => void;
  pageTitle: string;
  breadcrumbSection: string;
  notifications: NotificationItem[];
  unreadCount: number;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onOpenProfile: () => void;
  onLogout: () => void;
  children: ReactNode;
}

const ROLE_LABELS = {
  student: 'Student Portal',
  faculty: 'Faculty Workspace',
  admin: 'Administration',
} as const;

export function AppShell({
  session,
  navItems,
  activeRoute,
  onNavigate,
  pageTitle,
  breadcrumbSection,
  notifications,
  unreadCount,
  onMarkRead,
  onMarkAllRead,
  onOpenProfile,
  onLogout,
  children,
}: AppShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const handleNavClick = (id: string) => {
    onNavigate(id);
    setSidebarOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#F5F7FA] flex">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Persistent Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen w-[248px] bg-[#173B68] text-white flex flex-col shrink-0 transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-white/10 shrink-0">
          <button
            type="button"
            onClick={() => handleNavClick(navItems[0].id)}
            className="flex items-center gap-2.5 text-left cursor-pointer"
          >
            <div className="h-8 w-8 rounded-md bg-white p-1 shrink-0">
              <img
                src={ASSETS.crestLogo}
                alt="CampusResults crest"
                referrerPolicy="no-referrer"
                className="h-full w-full object-contain"
              />
            </div>
            <div className="min-w-0">
              <p className="font-display font-bold text-base tracking-tight leading-none whitespace-nowrap">
                CampusResults
              </p>
              <p className="text-[11px] text-white/70 mt-1 leading-none whitespace-nowrap">
                {ROLE_LABELS[session.profile.role]}
              </p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1.5 text-white/75 hover:text-white"
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const active = activeRoute === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#3778D5] text-white shadow-sm'
                    : 'text-white/80 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="shrink-0">{item.icon}</span>
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-white/10 space-y-1 shrink-0">
          <div className="px-3 py-2 flex items-center gap-2.5">
            <Avatar src={session.profile.avatar_url} name={session.profile.full_name} size="sm" className="border-white/20" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-white truncate">{session.profile.full_name}</p>
              <p className="text-[11px] font-mono text-white/70 truncate tabular-nums">
                {session.profile.identifier}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenProfile}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-white/80 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
          >
            <UserCog className="h-4 w-4 shrink-0" />
            Profile &amp; Password
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-white/80 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Main Content Wrapper */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb on left, functional notifications + profile on right */}
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-[#E2E8F0] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span className="hidden sm:inline truncate">{breadcrumbSection}</span>
                <span className="hidden sm:inline" aria-hidden="true">/</span>
                <span className="font-medium text-[#173B68] truncate">{pageTitle}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              aria-label={`Notifications (${unreadCount} unread)`}
              className="relative h-9 px-3 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F5F7FA] text-slate-700 flex items-center gap-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              <Bell className="h-4 w-4 text-[#173B68]" />
              <span className="hidden sm:inline">Notifications</span>
              {unreadCount > 0 && (
                <span className="font-mono font-semibold text-[#DC4545] tabular-nums">
                  ({unreadCount})
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onOpenProfile}
              className="flex items-center gap-2 pl-1 pr-2 py-1 rounded-lg hover:bg-[#F5F7FA] transition-colors cursor-pointer"
            >
              <Avatar src={session.profile.avatar_url} name={session.profile.full_name} size="sm" />
              <span className="hidden md:block text-xs font-semibold text-slate-800 max-w-[140px] truncate">
                {session.profile.full_name}
              </span>
            </button>
          </div>
        </header>

        {/* Scrollable Workspace Content */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1360px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Notification Slide-Over Drawer */}
      {notifOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="fixed inset-0 bg-slate-900/35" onClick={() => setNotifOpen(false)} />
          <div className="relative w-full max-w-md bg-white h-full shadow-xl border-l border-[#E2E8F0] flex flex-col">
            <div className="h-16 px-5 border-b border-[#E2E8F0] flex items-center justify-between shrink-0">
              <div>
                <h2 className="font-display font-bold text-base text-[#173B68]">Notifications</h2>
                <p className="text-xs text-slate-500 tabular-nums">
                  {unreadCount} unread · {notifications.length} total
                </p>
              </div>
              <div className="flex items-center gap-2">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={onMarkAllRead}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#3778D5] hover:text-[#173B68] px-2 py-1.5 rounded-md hover:bg-[#EBF3FD] cursor-pointer"
                  >
                    <CheckCheck className="h-3.5 w-3.5" />
                    Mark all read
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setNotifOpen(false)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                  aria-label="Close notifications"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#EEF2F6]">
              {notifications.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  No notifications at this time.
                </div>
              ) : (
                notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`p-4 transition-colors ${
                      n.is_read ? 'bg-white' : 'bg-[#EBF3FD]/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <p className={`text-sm ${n.is_read ? 'font-medium text-slate-800' : 'font-semibold text-[#173B68]'}`}>
                        {n.title}
                      </p>
                      {!n.is_read && (
                        <button
                          type="button"
                          onClick={() => onMarkRead(n.id)}
                          className="text-[11px] font-medium text-[#3778D5] hover:text-[#173B68] whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Mark read
                        </button>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">{n.message}</p>
                    <p className="text-[11px] text-slate-400 mt-2">
                      {n.category.replace('_', ' ')} ·{' '}
                      {new Date(n.created_at).toLocaleDateString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

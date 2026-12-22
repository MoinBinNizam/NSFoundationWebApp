import React, { useState, useEffect, useCallback, useRef } from 'react';
import { NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../services/api';
import { SystemTourModal } from './SystemTourModal';
import { ChangePasswordModal } from './ChangePasswordModal';
import { formatMoney } from '../utils/formatters';
import {
  Users,
  PieChart,
  CreditCard,
  Wallet,
  Repeat2,
  TrendingUp,
  Receipt,
  BarChart3,
  LogOut,
  Shield,
  Settings2,
  Database,
  Scale,
  FileText,
  Languages,
  Menu,
  X,
  Activity,
  Download,
  Bell,
  Compass,
  Clock,
  KeyRound,
} from 'lucide-react';

import { BrandLogo } from './BrandLogo';
import { usePreferences } from '../context/PreferencesContext';
import { localizeMemberName } from '../i18n/translations';
import { usePwaInstall } from '../hooks/usePwaInstall';
import { InstallAppModal } from './InstallAppModal';
import { CheckCircle2 } from 'lucide-react';

export const Layout: React.FC = () => {
  const { user, logout, canAccess } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [changePwdOpen, setChangePwdOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [pendingReceipts, setPendingReceipts] = useState<Array<{
    _id: string;
    receiptId: string;
    gateway: string;
    status: string;
    uploadedAt?: string;
    createdAt?: string;
    extractedData?: { amount?: number | null; memberName?: string | null };
    reviewedData?: {
      amount?: number;
      memberId?: { memberId?: string; name?: string } | null;
      custodyAccountId?: { name?: string; channel?: string } | null;
    };
    memberMatch?: { selectedMemberId?: { memberId?: string; name?: string } | null };
    custodyMatch?: { selectedCustodyAccountId?: { name?: string; channel?: string } | null };
  }>>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const notifRef = useRef<HTMLDivElement>(null);
  const { language, setLanguage, t } = usePreferences();

  const canReviewReceipts =
    user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN' || user?.role === 'ACCOUNTANT';

  const fetchPendingNotifications = useCallback(async () => {
    if (!canReviewReceipts) return;
    try {
      const res = await apiRequest<typeof pendingReceipts>('/payments/receipts/notifications');
      const items = Array.isArray(res.data) ? res.data : [];
      setPendingReceipts(items);
      setPendingCount(typeof (res as unknown as { total?: number }).total === 'number' ? (res as unknown as { total: number }).total : items.length);
    } catch {
      // Ignore transient notification fetch errors
    }
  }, [canReviewReceipts]);

  useEffect(() => {
    fetchPendingNotifications();
    if (!canReviewReceipts) return;
    const interval = setInterval(fetchPendingNotifications, 60000);
    const onReceiptsUpdated = () => {
      void fetchPendingNotifications();
    };
    window.addEventListener('receipts:updated', onReceiptsUpdated);
    return () => {
      clearInterval(interval);
      window.removeEventListener('receipts:updated', onReceiptsUpdated);
    };
  }, [canReviewReceipts, fetchPendingNotifications]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const userTourId = user?.id || user?.email;
    if (!userTourId) return;
    const tourKey = `ns_tour_completed_${userTourId}`;
    if (!localStorage.getItem(tourKey)) {
      setTourOpen(true);
    }
  }, [user?.id, user?.email]);

  const handleCloseTour = (markCompleted = true) => {
    const userTourId = user?.id || user?.email;
    if (markCompleted && userTourId) {
      localStorage.setItem(`ns_tour_completed_${userTourId}`, '1');
    }
    setTourOpen(false);
  };
  const {
    isInstalled,
    hasNativePrompt,
    platform,
    showModal,
    setShowModal,
    triggerInstall,
  } = usePwaInstall();

  const handleLogout = () => {
    logout(true);
    navigate('/login');
  };

  const currentModuleTitle = location.pathname.startsWith('/member-portal')
    ? 'My Member Account'
    : location.pathname.startsWith('/distribution')
    ? 'Final Distribution'
    : location.pathname.startsWith('/preferences')
    ? 'Language & Appearance'
    : location.pathname.startsWith('/settings')
    ? 'Settings'
    : location.pathname.startsWith('/migrations')
    ? 'Historical Migration'
    : location.pathname.startsWith('/governance')
    ? 'Annual Governance'
    : location.pathname.startsWith('/documents')
    ? 'Statements & Reports'
    : location.pathname.startsWith('/audit')
    ? 'Audit & Security'
    : location.pathname.startsWith('/dashboard') || location.pathname.startsWith('/reports')
    ? 'Dashboard & Reports'
    : location.pathname.startsWith('/expenses')
    ? 'Expense Management'
    : location.pathname.startsWith('/reinvestments')
    ? 'Project Wallets & Reinvestment'
    : location.pathname.startsWith('/investments')
    ? 'Investment Management'
    : location.pathname.startsWith('/custody')
    ? 'Accountant Custody Ledger'
    : location.pathname.startsWith('/payments')
    ? 'Contributions & Payments'
    : location.pathname.startsWith('/dues')
    ? 'Outstanding Dues'
    : location.pathname.startsWith('/shares')
    ? 'Shares & Annual Account'
    : 'Member Management';

  const navItems = [
    ...((user?.role === 'MEMBER' || Boolean(user?.memberId)) ? [{ label: 'My Member Account', path: '/member-portal', icon: Users }] : []),
    ...(user?.role !== 'MEMBER' && canAccess('DASHBOARD', 'view') ? [{ label: 'Dashboard & Reports', path: '/dashboard', icon: BarChart3 }] : []),
    ...(canAccess('DOCUMENTS', 'view') ? [{ label: 'Statements & Reports', path: '/documents', icon: FileText }] : []),
    ...(canAccess('MEMBERS', 'view') ? [{ label: 'Member Management', path: '/members', icon: Users }] : []),
    ...(canAccess('SHARES', 'view') ? [{ label: 'Shares & Annual Account', path: '/shares', icon: PieChart }] : []),
    ...(canAccess('PAYMENTS', 'view') ? [{ label: 'Contributions & Payments', path: '/payments', icon: CreditCard }] : []),
    ...(canAccess('DUES', 'view') ? [{ label: 'Outstanding Dues', path: '/dues', icon: Activity }] : []),
    ...(canAccess('CUSTODY', 'view') ? [{ label: 'Accountant Custody', path: '/custody', icon: Wallet }] : []),
    ...(canAccess('INVESTMENTS', 'view') ? [{ label: 'Investments', path: '/investments', icon: TrendingUp }] : []),
    ...(canAccess('PROJECT_WALLETS', 'view') ? [{ label: 'Project Wallets', path: '/reinvestments', icon: Repeat2 }] : []),
    ...(canAccess('EXPENSES', 'view') ? [{ label: 'Expenses', path: '/expenses', icon: Receipt }] : []),
    { label: 'Language & Appearance', path: '/preferences', icon: Languages, badge: 'Settings' },
    ...(canAccess('SETTINGS', 'view')
      ? [{
          label: 'Settings',
          path: '/settings',
          icon: Settings2,
          ...(user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN' ? { badge: 'Admin' } : {}),
        }]
      : []),
    ...(user?.role !== 'MEMBER' && canAccess('GOVERNANCE', 'view') ? [{ label: 'Annual Governance', path: '/governance', icon: Scale, badge: 'Admin' }] : []),
    ...(user?.role !== 'MEMBER' && canAccess('AUDIT', 'view') ? [{ label: 'Audit & Security', path: '/audit', icon: Shield, badge: 'Admin' }] : []),
    ...(user?.role !== 'MEMBER' && canAccess('MIGRATIONS', 'view') ? [{ label: 'Historical Migration', path: '/migrations', icon: Database, badge: 'Admin' }] : []),
    ...(canAccess('DISTRIBUTION', 'view') ? [{ label: 'Final Distribution', path: '/distribution', icon: PieChart }] : []),
  ];

  return (
    <div className="flex min-h-screen bg-[#0B0F19] text-gray-100">
      {/* Mobile Drawer Backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Sidebar - Desktop (fixed) & Mobile (drawer) */}
      <aside
        className={`fixed lg:sticky top-0 h-[100dvh] max-h-[100dvh] z-50 shrink-0 w-[270px] bg-[#111827] border-r border-white/10 flex flex-col transition-transform duration-300 ease-in-out lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Brand Header */}
        <div className="p-5 border-b border-white/10 flex items-center justify-between shrink-0">
          <div className="flex min-w-0 items-center gap-3">
            <BrandLogo size="md" editable={user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN'} />
            <div>
              <h1 className="text-xl font-extrabold tracking-tight text-white flex items-center gap-1.5">
                NS Foundation
              </h1>
              <p className="text-[11px] text-gray-400 font-medium">
                এন এস ফাউন্ডেশন সমবায় সমিতি
              </p>
            </div>
          </div>

          {/* Close button for mobile drawer */}
          <button
            onClick={() => setMobileOpen(false)}
            className="lg:hidden text-gray-400 hover:text-white p-2 rounded-lg hover:bg-white/10"
            aria-label="Close navigation menu"
          >
            <X size={20} />
          </button>
        </div>

        {/* Navigation Items */}
        <nav className="p-3 flex-1 min-h-0 overflow-y-auto space-y-1">
          <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500 px-3 pt-2 pb-1.5">
            {t('Core Modules')}
          </p>
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.path}
                to={item.path}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  `flex items-center justify-between px-3.5 py-2.5 rounded-lg text-xs transition-all duration-200 ${
                    isActive
                      ? 'bg-blue-500/15 border border-blue-500/30 text-white font-semibold shadow-sm'
                      : 'text-gray-400 hover:text-white hover:bg-white/5 border border-transparent font-medium'
                  }`
                }
              >
                <div className="flex items-center gap-3">
                  <Icon size={18} />
                  <span>{t(item.label)}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {item.badge && (
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-500/25 text-blue-400 border border-blue-500/30">
                      {t(item.badge)}
                    </span>
                  )}
                </div>
              </NavLink>
            );
          })}
        </nav>

        {/* User Card & Logout Footer */}
        <div className="p-4 border-t border-white/10 bg-[#0d1320] shrink-0">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5 overflow-hidden">
              <div className="w-9 h-9 rounded-full bg-gradient-to-br from-emerald-500 to-emerald-700 flex items-center justify-center text-white font-bold text-sm shrink-0 shadow-inner">
                {user?.name ? user.name.charAt(0).toUpperCase() : 'U'}
              </div>
              <div className="overflow-hidden">
                <p className="text-xs font-semibold text-white truncate max-w-[130px]">
                  {localizeMemberName(user?.name, language)}
                </p>
                <div className="flex items-center gap-1 mt-0.5">
                  <Shield size={12} className="text-blue-400 shrink-0" />
                  <span className="text-[10px] text-blue-400 font-semibold tracking-wide">
                    {user?.role === 'SUPER_ADMIN' || user?.role === 'ADMIN'
                      ? t(user.role)
                      : user?.designation && user.designation !== 'GENERAL_MEMBER'
                      ? t(user.designation)
                      : user?.accountantType
                      ? `${t(user.accountantType)} ${t('ACC')}`
                      : t(user?.role || '')}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  setChangePwdOpen(true);
                }}
                title={t('Change Password')}
                aria-label={t('Change Password')}
                className="text-gray-400 hover:text-blue-400 p-2 rounded-md hover:bg-white/5 transition-colors"
              >
                <KeyRound size={17} />
              </button>
              <button
                onClick={handleLogout}
                title={t('Sign Out')}
                aria-label={t('Sign Out')}
                className="text-gray-400 hover:text-red-400 p-2 rounded-md hover:bg-white/5 transition-colors"
              >
                <LogOut size={18} />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Body */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header Bar */}
        <header className="h-16 border-b border-white/10 bg-[#111827]/75 backdrop-blur-md flex items-center justify-between px-3 sm:px-6 lg:px-8 sticky top-0 z-40">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 max-w-[50%] sm:max-w-none">
            {/* Mobile Hamburger Toggle */}
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden text-gray-400 hover:text-white p-1.5 sm:p-2 rounded-lg hover:bg-white/5 shrink-0"
              aria-label="Toggle navigation menu"
            >
              <Menu size={20} />
            </button>

            <div className="flex min-w-0 items-center gap-2 text-xs">
              <span className="text-gray-500 hidden sm:inline">{t('Modules')} /</span>
              <span className="truncate font-semibold text-white text-xs sm:text-sm" title={t(currentModuleTitle)}>{t(currentModuleTitle)}</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {canReviewReceipts && (
              <div className="relative" ref={notifRef}>
                <button
                  type="button"
                  onClick={() => {
                    setNotifOpen((prev) => !prev);
                    void fetchPendingNotifications();
                  }}
                  className="relative btn btn-secondary btn-sm !px-0 w-9 h-9 justify-center shrink-0 border-white/15 hover:border-blue-500/40"
                  title={language === 'bn' ? 'অপেক্ষমাণ রিসিট নোটিফিকেশন' : 'Pending Receipt Notifications'}
                  aria-label={language === 'bn' ? 'অপেক্ষমাণ রিসিট নোটিফিকেশন' : 'Pending Receipt Notifications'}
                >
                  <Bell size={18} className={pendingCount > 0 ? 'text-amber-300' : 'text-gray-300'} />
                  {pendingCount > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-extrabold flex items-center justify-center shadow ring-2 ring-[#111827]">
                      {pendingCount > 99 ? '99+' : pendingCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="fixed left-3 right-3 top-[68px] sm:left-auto sm:top-auto sm:absolute sm:right-0 sm:mt-2 sm:w-96 rounded-2xl border border-white/15 bg-[#111827] shadow-2xl shadow-black/60 z-50 overflow-hidden">
                    <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between bg-slate-900/90">
                      <div>
                        <p className="text-xs font-bold text-white">
                          {language === 'bn' ? 'রিসিট যাচাই নোটিফিকেশন' : 'Receipt Review Notifications'}
                        </p>
                        <p className="text-[11px] text-gray-400">
                          {pendingCount > 0
                            ? (language === 'bn' ? `${pendingCount}টি অপেক্ষমাণ রিসিট রয়েছে` : `${pendingCount} pending receipt(s) awaiting review`)
                            : (language === 'bn' ? 'কোনো অপেক্ষমাণ রিসিট নেই' : 'No pending receipts')}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          navigate('/payments?tab=ocr');
                        }}
                        className="text-[11px] font-bold text-blue-400 hover:text-blue-300"
                      >
                        {language === 'bn' ? 'সব দেখুন' : 'View All'}
                      </button>
                    </div>
                    <div className="max-h-80 overflow-y-auto divide-y divide-white/5">
                      {pendingReceipts.length > 0 ? (
                        pendingReceipts.map((item) => {
                          const memberObj = item.reviewedData?.memberId || item.memberMatch?.selectedMemberId;
                          const memberLabel = memberObj?.name
                            ? localizeMemberName(memberObj.name, language)
                            : item.extractedData?.memberName || (language === 'bn' ? 'অজানা সদস্য' : 'Unmatched Member');
                          const amt = item.reviewedData?.amount ?? item.extractedData?.amount ?? 0;
                          const custodyObj = item.reviewedData?.custodyAccountId || item.custodyMatch?.selectedCustodyAccountId;
                          const createdAt = item.uploadedAt || item.createdAt;
                          return (
                            <button
                              key={item._id}
                              type="button"
                              onClick={() => {
                                setNotifOpen(false);
                                navigate(`/payments?tab=ocr&receiptId=${encodeURIComponent(item.receiptId)}`);
                              }}
                              className="w-full text-left px-4 py-3 hover:bg-white/5 transition-colors flex items-start justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-white truncate">
                                  {memberLabel} {memberObj?.memberId ? `(${memberObj.memberId})` : ''}
                                </p>
                                <p className="text-[11px] text-gray-400 truncate mt-0.5">
                                  {custodyObj?.name || item.gateway} · <span className="font-mono text-emerald-300">{formatMoney(Number(amt) || 0)}</span>
                                </p>
                                {createdAt && (
                                  <p className="text-[10px] text-gray-500 flex items-center gap-1 mt-1">
                                    <Clock size={10} />
                                    {new Date(createdAt).toLocaleString()}
                                  </p>
                                )}
                              </div>
                              <span className="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                {language === 'bn' ? 'যাচাই বাকি' : 'Pending'}
                              </span>
                            </button>
                          );
                        })
                      ) : (
                        <div className="px-4 py-6 text-center text-xs text-gray-400">
                          {language === 'bn' ? 'সকল পেমেন্ট রিসিট নিষ্পন্ন হয়েছে।' : 'All submitted receipts have been processed.'}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={() => setTourOpen(true)}
              className="btn btn-secondary btn-sm gap-1 !px-0 sm:!px-2.5 w-9 sm:w-auto h-9 justify-center shrink-0 text-blue-300 border-blue-500/25 hover:bg-blue-500/10"
              title={language === 'bn' ? 'সিস্টেম গাইড ট্যুর' : 'System Tour'}
              aria-label={language === 'bn' ? 'সিস্টেম গাইড ট্যুর' : 'System Tour'}
            >
              <Compass size={17} className="shrink-0" />
              <span className="hidden md:inline text-xs font-bold">
                {language === 'bn' ? 'ট্যুর' : 'Tour'}
              </span>
            </button>
            <button
              onClick={triggerInstall}
              className={`btn btn-secondary btn-sm gap-1 sm:gap-1.5 !px-0 sm:!px-2.5 w-9 sm:w-auto sm:min-w-[108px] h-9 justify-center transition-all shrink-0 ${
                isInstalled
                  ? 'text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/10'
                  : 'text-amber-300 border-amber-500/30 hover:bg-amber-500/10 shadow-sm'
              }`}
              title={
                isInstalled
                  ? (language === 'bn' ? 'অ্যাপ ইতিমধ্যে ইনস্টলড আছে' : 'App is already installed')
                  : (language === 'bn' ? 'ডেস্কটপ ও মোবাইল অ্যাপ ইনস্টল করুন' : 'Install Desktop & Mobile App')
              }
              aria-label={language === 'bn' ? 'ডেস্কটপ ও মোবাইল অ্যাপ ইনস্টল করুন' : 'Install Desktop & Mobile App'}
            >
              {isInstalled ? <CheckCircle2 size={16} className="shrink-0" /> : <Download size={16} className="shrink-0" />}
              <span className="hidden sm:inline font-bold text-xs">
                {isInstalled
                  ? (language === 'bn' ? 'ইনস্টল্ড ✓' : 'Installed ✓')
                  : (language === 'bn' ? 'অ্যাপ ইনস্টল' : 'Install App')}
              </span>
            </button>
            <button
              onClick={() => setLanguage(language === 'en' ? 'bn' : 'en')}
              className="btn btn-secondary btn-sm gap-1 sm:gap-1.5 px-1.5 sm:px-2.5 font-bold w-[62px] sm:w-[84px] h-9 justify-center text-center shrink-0 transition-none"
              title={t('Switch language')}
              aria-label={t('Switch language')}
              data-localization-skip
            >
              <Languages size={15} className="text-blue-400 shrink-0" />
              <span className="w-7 sm:w-9 text-center font-bold tracking-wide shrink-0 text-[11px] sm:text-xs">{language === 'en' ? 'বাংলা' : 'EN'}</span>
            </button>
            <span className="badge badge-active hidden md:inline-flex text-[11px] py-1 min-w-[130px] justify-center text-center shrink-0">
              {t('System Operational')}
            </span>
          </div>
        </header>

        <InstallAppModal
          isOpen={showModal}
          onClose={() => setShowModal(false)}
          hasNativePrompt={hasNativePrompt}
          onNativeInstall={triggerInstall}
          isInstalled={isInstalled}
          initialPlatform={platform}
        />

        <SystemTourModal
          isOpen={tourOpen}
          onClose={handleCloseTour}
        />

        <ChangePasswordModal
          isOpen={changePwdOpen}
          onClose={() => setChangePwdOpen(false)}
        />

        {/* Page Outlet */}
        <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>

        {/* Footer */}
        <footer className="py-4 px-4 sm:px-6 border-t border-white/5 bg-[#0B0F19]/60 text-center text-xs sm:text-sm text-gray-500">
          <p data-localization-skip>
            {language === 'bn' ? (
              <>
                ডিজাইন অ্যান্ড ডেভেলপড বাই <span className="text-gray-300 font-medium">মঈন উদ্দীন</span> · অল রাইটস রিজার্ভড বাই{' '}
                <span className="text-gray-300 font-medium">এনএস ফাউন্ডেশন</span>।
              </>
            ) : (
              <>
                Designed & Developed by <span className="text-gray-300 font-medium">Moin Uddin</span> · © All Rights Reserved by{' '}
                <span className="text-gray-300 font-medium">NS Foundation</span>.
              </>
            )}
          </p>
        </footer>
      </div>
    </div>
  );
};

import React from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';

export const ProtectedRoute: React.FC<{
  children: React.ReactNode;
  roles?: Array<'ADMIN' | 'ACCOUNTANT' | 'MEMBER' | 'INVESTMENT_MANAGER' | 'SUPER_ADMIN'>;
  moduleKey?: string;
  blockMember?: boolean;
}> = ({ children, roles, moduleKey, blockMember = false }) => {
  const { isAuthenticated, loading, user, canAccess } = useAuth();
  const { language } = usePreferences();
  const location = useLocation();
  const navigate = useNavigate();

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen bg-[#0B0F19]">
        <div className="text-center text-gray-400">
          <div className="w-10 h-10 border-[3px] border-white/10 border-t-blue-500 rounded-full animate-spin mx-auto mb-4" />
          <p className="text-sm font-medium">Verifying secure session...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // A temporary roster password can establish identity only. Do not render any
  // application route until the Member creates their personal password.
  if (user?.mustChangePassword && location.pathname !== '/change-password') {
    return <Navigate to="/change-password" replace />;
  }

  if (roles && (!user || !roles.includes(user.role))) {
    return <Navigate to="/dashboard" replace />;
  }

  if (moduleKey && ((blockMember && user?.role === 'MEMBER') || !canAccess(moduleKey, 'view'))) {
    const isBn = language === 'bn';
    return (
      <div className="max-w-xl mx-auto my-12 glass-card p-8 text-center border border-amber-500/25 space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center mx-auto">
          <Lock size={22} />
        </div>
        <h2 className="text-lg font-bold text-white">
          {isBn ? 'মডিউল অ্যাক্সেস সীমিত' : 'Module Not Accessible'}
        </h2>
        <p className="text-sm text-gray-300 leading-relaxed">
          {isBn
            ? 'এই মডিউলটি বর্তমানে আপনার অ্যাকাউন্টের জন্য অ্যাক্সেসেবল নয়। প্রয়োজন হলে অনুগ্রহ করে সুপার অ্যাডমিনের সাথে যোগাযোগ করুন।'
            : 'This module is not accessible for your account. Please contact your Super Admin if you require access.'}
        </p>
        <div className="pt-2">
          <button
            type="button"
            onClick={() => navigate(user?.role === 'MEMBER' ? '/member-portal' : '/dashboard')}
            className="btn btn-secondary btn-sm"
          >
            {isBn ? 'হোম পেজে ফিরে যান' : 'Return to Home'}
          </button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};

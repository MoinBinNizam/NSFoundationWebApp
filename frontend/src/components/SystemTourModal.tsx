import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Compass,
  X,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  BarChart3,
  Users,
  CreditCard,
  Wallet,
  Languages,
  FileText,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';

interface TourStep {
  id: string;
  path: string;
  icon: LucideIcon;
  titleEn: string;
  titleBn: string;
  descEn: string;
  descBn: string;
  actionEn: string;
  actionBn: string;
}

interface SystemTourModalProps {
  isOpen: boolean;
  onClose: (markCompleted?: boolean) => void;
}

export const SystemTourModal: React.FC<SystemTourModalProps> = ({ isOpen, onClose }) => {
  const { user, canAccess } = useAuth();
  const { language } = usePreferences();
  const navigate = useNavigate();
  const [stepIndex, setStepIndex] = useState(0);
  const isBn = language === 'bn';

  const steps = useMemo<TourStep[]>(() => {
    const list: TourStep[] = [];
    if (user?.role === 'MEMBER') {
      list.push(
        {
          id: 'member-portal',
          path: '/member-portal',
          icon: Users,
          titleEn: 'My Member Account & Dues',
          titleBn: 'আমার সদস্য হিসাব ও বকেয়া',
          descEn: 'View your total shares, paid contributions, pending monthly dues, and full payment history in one place.',
          descBn: 'আপনার মোট শেয়ার, পরিশোধিত চাঁদা, বকেয়া কিস্তি এবং সম্পূর্ণ পেমেন্ট ইতিহাস এক নজরে দেখুন।',
          actionEn: 'Open My Account',
          actionBn: 'আমার একাউন্ট দেখুন',
        },
        {
          id: 'deposit-slip',
          path: '/member-portal',
          icon: CreditCard,
          titleEn: 'Upload Payment Receipt',
          titleBn: 'পেমেন্ট রিসিট আপলোড করুন',
          descEn: 'After sending bKash, Nagad, or Bank payment, upload your receipt slip here. Your accountant will receive a notification and verify it.',
          descBn: 'বিকাশ, নগদ বা ব্যাংকে টাকা পাঠানোর পর রিসিটের ছবি এখানে আপলোড করুন। আপনার হিসাবরক্ষক সাথে সাথে নোটিফিকেশন পাবেন ও যাচাই করবেন।',
          actionEn: 'Go to Deposit Upload',
          actionBn: 'রিসিট আপলোডে যান',
        },
        {
          id: 'documents',
          path: '/documents',
          icon: FileText,
          titleEn: 'Statements & Annual Reports',
          titleBn: 'স্টেটমেন্ট ও বার্ষিক প্রতিবেদন',
          descEn: 'Download your official member statement PDF and authorized annual financial reports anytime.',
          descBn: 'যেকোনো সময় আপনার অফিসিয়াল সদস্য স্টেটমেন্ট PDF এবং অনুমোদিত বার্ষিক প্রতিবেদন ডাউনলোড করুন।',
          actionEn: 'Open Statements',
          actionBn: 'স্টেটমেন্ট দেখুন',
        }
      );
    } else {
      if (canAccess('DASHBOARD', 'view')) {
        list.push({
          id: 'dashboard',
          path: '/dashboard',
          icon: BarChart3,
          titleEn: 'Executive Dashboard & Analytics',
          titleBn: 'ড্যাশবোর্ড ও আর্থিক সারসংক্ষেপ',
          descEn: 'Monitor society net worth, liquid custody balances, overdue members, and active investment progress in real time.',
          descBn: 'সমিতির মোট সম্পদ, নগদ ও জিম্মা ব্যালেন্স, বকেয়া সদস্য এবং চলমান বিনিয়োগ প্রকল্পের লাইভ অবস্থা দেখুন।',
          actionEn: 'Go to Dashboard',
          actionBn: 'ড্যাশবোর্ডে যান',
        });
      }
      if (canAccess('PAYMENTS', 'view')) {
        list.push({
          id: 'payments',
          path: '/payments?tab=ocr',
          icon: CreditCard,
          titleEn: 'Contributions & Receipt Review',
          titleBn: 'চাঁদা সংগ্রহ ও রিসিট যাচাই',
          descEn: 'Record member payments or review uploaded member slips from the top notification bell and post them to the ledger.',
          descBn: 'সদস্যদের চাঁদা এন্ট্রি করুন অথবা উপরের নোটিফিকেশন বেল থেকে সদস্যদের আপলোড করা রিসিট যাচাই করে লেজারে যুক্ত করুন।',
          actionEn: 'Open Receipt Queue',
          actionBn: 'রিসিট কিউ দেখুন',
        });
      }
      if (canAccess('CUSTODY', 'view')) {
        list.push({
          id: 'custody',
          path: '/custody',
          icon: Wallet,
          titleEn: 'Accountant Custody Ledger',
          titleBn: 'হিসাবরক্ষক জিম্মা লেজার',
          descEn: 'Track cash, bank, and MFS balances held by each authorized accountant and record verified custody transfers.',
          descBn: 'প্রতিটি হিসাবরক্ষকের হাতে থাকা নগদ, ব্যাংক ও মোবাইল ওয়ালেট ব্যালেন্স এবং ফান্ড ট্রান্সফার হিসাব রাখুন।',
          actionEn: 'Open Custody Ledger',
          actionBn: 'কাস্টডি লেজারে যান',
        });
      }
      if (canAccess('MEMBERS', 'view')) {
        list.push({
          id: 'members',
          path: '/members',
          icon: Users,
          titleEn: 'Member Directory & Profiles',
          titleBn: 'সদস্য ব্যবস্থাপনা ও প্রোফাইল',
          descEn: 'Manage member profiles, share counts, governing body designations, and exit settlements.',
          descBn: 'সদস্যদের তথ্য, শেয়ার সংখ্যা, পরিচালনা পর্ষদের পদবি ও এক্সিট সেটেলমেন্ট পরিচালনা করুন।',
          actionEn: 'Open Members',
          actionBn: 'সদস্য তালিকায় যান',
        });
      }
    }

    list.push({
      id: 'preferences',
      path: '/preferences',
      icon: Languages,
      titleEn: 'Language, Fonts & Account Sign Out',
      titleBn: 'ভাষা, বাংলা ফন্ট ও লগআউট',
      descEn: 'Switch between Bangla (SolaimanLipi / SutonnyMJ) and English anytime, and find your profile & Sign Out button at the bottom of the left sidebar.',
      descBn: 'যেকোনো সময় বাংলা (সোলাইমানলিপি / সুতন্নীএমজে) ও ইংরেজি ফন্ট পরিবর্তন করুন। বাম পাশের সাইডবারের নিচে আপনার নাম ও লগআউট বাটন রয়েছে।',
      actionEn: 'Open Appearance',
      actionBn: 'ভাষা ও ফন্ট দেখুন',
    });

    return list;
  }, [user?.role, canAccess]);

  if (!isOpen || steps.length === 0) return null;

  const currentStep = steps[Math.min(stepIndex, steps.length - 1)];
  const StepIcon = currentStep.icon;
  const isFirst = stepIndex === 0;
  const isLast = stepIndex >= steps.length - 1;

  const handleGoToModule = () => {
    navigate(currentStep.path);
    if (isLast) {
      onClose(true);
    } else {
      setStepIndex((prev) => prev + 1);
    }
  };

  return (
    <div className="modal-overlay z-[60]">
      <div className="modal-content max-w-lg border border-blue-500/30 shadow-2xl shadow-blue-950/50">
        {/* Header */}
        <div className="p-5 border-b border-white/10 flex items-center justify-between gap-3 bg-gradient-to-r from-blue-950/50 via-slate-900 to-slate-900">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-400">
              <Compass size={19} />
            </div>
            <div>
              <h3 className="font-bold text-white text-sm sm:text-base flex items-center gap-2">
                <span>{isBn ? 'সিস্টেম গাইড ট্যুর' : 'Interactive System Tour'}</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/20 text-blue-300 border border-blue-500/30">
                  {stepIndex + 1} / {steps.length}
                </span>
              </h3>
              <p className="text-[11px] text-gray-400">
                {isBn ? 'গুরুত্বপূর্ণ কাজগুলো ধাপে ধাপে দেখে নিন' : 'Step-by-step walkthrough of key tasks'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onClose(true)}
            className="text-gray-400 hover:text-white p-1.5 rounded-lg hover:bg-white/10"
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
          >
            <X size={18} />
          </button>
        </div>

        {/* Step Body */}
        <div className="p-5 sm:p-6 space-y-5">
          {/* Progress dots */}
          <div className="flex items-center gap-1.5">
            {steps.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStepIndex(idx)}
                className={`h-1.5 rounded-full transition-all ${
                  idx === stepIndex
                    ? 'flex-1 bg-blue-500'
                    : idx < stepIndex
                    ? 'w-6 bg-emerald-500/70'
                    : 'w-4 bg-white/15'
                }`}
                aria-label={`Step ${idx + 1}`}
              />
            ))}
          </div>

          <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-4 sm:p-5 space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-blue-600/25 to-indigo-600/25 border border-blue-500/30 flex items-center justify-center text-blue-300 shrink-0">
                <StepIcon size={22} />
              </div>
              <div>
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                  <Sparkles size={11} />
                  {isBn ? `ধাপ ${stepIndex + 1}` : `Step ${stepIndex + 1}`}
                </span>
                <h4 className="text-base font-bold text-white leading-snug">
                  {isBn ? currentStep.titleBn : currentStep.titleEn}
                </h4>
              </div>
            </div>
            <p className="text-sm text-gray-300 leading-relaxed">
              {isBn ? currentStep.descBn : currentStep.descEn}
            </p>
            <div className="pt-1">
              <button
                type="button"
                onClick={handleGoToModule}
                className="btn btn-secondary btn-sm text-blue-300 border-blue-500/30 hover:bg-blue-500/15"
              >
                <span>{isBn ? currentStep.actionBn : currentStep.actionEn}</span>
                <ArrowRight size={14} />
              </button>
            </div>
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => onClose(true)}
              className="text-xs font-semibold text-gray-400 hover:text-white px-2 py-1.5 rounded-lg hover:bg-white/5 transition-colors"
            >
              {isBn ? 'ট্যুর স্কিপ করুন' : 'Skip Tour'}
            </button>

            <div className="flex items-center gap-2">
              {!isFirst && (
                <button
                  type="button"
                  onClick={() => setStepIndex((prev) => Math.max(0, prev - 1))}
                  className="btn btn-secondary btn-sm"
                >
                  <ArrowLeft size={14} />
                  <span>{isBn ? 'পূর্ববর্তী' : 'Previous'}</span>
                </button>
              )}
              {isLast ? (
                <button
                  type="button"
                  onClick={() => onClose(true)}
                  className="btn btn-primary btn-sm"
                >
                  <CheckCircle2 size={14} />
                  <span>{isBn ? 'সম্পন্ন করুন' : 'Finish'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setStepIndex((prev) => Math.min(steps.length - 1, prev + 1))}
                  className="btn btn-primary btn-sm"
                >
                  <span>{isBn ? 'পরবর্তী ধাপ' : 'Next'}</span>
                  <ArrowRight size={14} />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

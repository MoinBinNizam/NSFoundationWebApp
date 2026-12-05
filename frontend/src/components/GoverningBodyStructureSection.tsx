import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Users } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';

export interface GoverningBodyMemberItem {
  _id: string;
  role: string;
  titleEn: string;
  titleBn: string;
  status: 'ACTIVE' | 'INACTIVE';
  order: number;
  memberId?: {
    _id: string;
    memberId: string;
    name: string;
  } | null;
}

const BN_NAME_MAP: Record<string, string> = {
  'salah uddin shuvo': 'সালাহ উদ্দিন শুভ',
  'salahuddin shuvo': 'সালাহ উদ্দিন শুভ',
  'safiqul islam': 'সফিকুল ইসলাম',
  'moin uddin': 'মঈন উদ্দীন',
  'nurul amin samrat': 'নুরুল আমিন সম্রাট',
  'nurul islam samrat': 'নুরুল আমিন সম্রাট',
  'nayem islam': 'নাঈম ইসলাম',
  'abdul hannan khan': 'আব্দুল হান্নান খান',
};

function cleanMemberName(rawName: string | undefined | null): string {
  if (!rawName) return '';
  return rawName
    .replace(/\s*-\s*(Director|President|Accountant|Asst\.?\s*Acc|GS|Convener)\b/gi, '')
    .trim();
}

function localizeMemberName(rawName: string | undefined | null, language: 'bn' | 'en'): string {
  const cleaned = cleanMemberName(rawName);
  if (!cleaned) return '';
  if (language === 'bn') {
    const mapped = BN_NAME_MAP[cleaned.toLowerCase()];
    if (mapped) return mapped;
  }
  return cleaned;
}

const FALLBACK_BOARD: GoverningBodyMemberItem[] = [
  { _id: 'fb-1', role: 'DIRECTOR', titleEn: 'Director / Advisor', titleBn: 'পরিচালক (Director)', status: 'ACTIVE', order: 1, memberId: { _id: 'fb-m1', memberId: 'NSF001', name: 'Salah Uddin Shuvo' } },
  { _id: 'fb-2', role: 'PRESIDENT', titleEn: 'President', titleBn: 'সভাপতি (President)', status: 'ACTIVE', order: 2, memberId: { _id: 'fb-m2', memberId: 'NSF002', name: 'Safiqul Islam' } },
  { _id: 'fb-3', role: 'ACCOUNTANT', titleEn: 'Primary Accountant', titleBn: 'প্রধান হিসাবরক্ষক', status: 'ACTIVE', order: 3, memberId: { _id: 'fb-m3', memberId: 'NSF003', name: 'Moin Uddin' } },
  { _id: 'fb-4', role: 'ASSISTANT_ACCOUNTANT', titleEn: 'Assistant Accountant', titleBn: 'সহকারী হিসাবরক্ষক', status: 'ACTIVE', order: 4, memberId: { _id: 'fb-m4', memberId: 'NSF004', name: 'Nurul Amin Samrat' } },
  { _id: 'fb-5', role: 'GENERAL_SECRETARY', titleEn: 'General Secretary (GS)', titleBn: 'সাধারণ সম্পাদক (GS)', status: 'ACTIVE', order: 5, memberId: { _id: 'fb-m5', memberId: 'NSF005', name: 'Nayem Islam' } },
  { _id: 'fb-6', role: 'CONVENER', titleEn: 'Convener', titleBn: 'আহ্বায়ক (Convener)', status: 'ACTIVE', order: 6, memberId: { _id: 'fb-m6', memberId: 'NSF006', name: 'Abdul Hannan Khan' } },
];

export const GoverningBodyStructureSection: React.FC<{
  initialBoardList?: GoverningBodyMemberItem[];
  className?: string;
}> = ({ initialBoardList, className = '' }) => {
  const { canAccess } = useAuth();
  const { language } = usePreferences();
  const isBn = language === 'bn';
  const [boardList, setBoardList] = useState<GoverningBodyMemberItem[]>(initialBoardList || []);

  useEffect(() => {
    if (initialBoardList && initialBoardList.length > 0) {
      setBoardList(initialBoardList);
      return;
    }
    let mounted = true;
    apiRequest<GoverningBodyMemberItem[]>('/members/governing-body')
      .then((res) => {
        if (mounted && Array.isArray(res.data) && res.data.length > 0) {
          setBoardList(res.data);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [initialBoardList]);

  const activeBoard = (boardList.length > 0 ? boardList : FALLBACK_BOARD).filter(
    (b) => b.status === 'ACTIVE'
  );

  return (
    <div className={`glass-card rounded-2xl border border-white/10 p-4 sm:p-5 ${className}`}>
      <div className="flex items-start gap-3">
        <div className="w-8 h-8 rounded-lg bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400 shrink-0 mt-0.5">
          <Users size={16} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
            <h4 className="text-xs font-bold text-white uppercase tracking-wider">
              {isBn
                ? 'কার্যনির্বাহী পরিচালনা পর্ষদ (Governing Body) পদবি ও দায়িত্ব কাঠামো'
                : 'Governing Body Executive Roles & Structure'}
            </h4>
            <div className="flex items-center gap-2">
              <span className="text-[10px] text-slate-400 bg-white/5 px-2 py-0.5 rounded border border-white/5">
                {isBn ? `${activeBoard.length} জন সদস্য` : `${activeBoard.length} Active Members`}
              </span>
              {canAccess('MEMBERS', 'view') && (
                <Link
                  to="/members?tab=GOVERNING_BODY"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-bold bg-indigo-500/15 text-indigo-300 hover:text-white hover:bg-indigo-500/25 border border-indigo-500/30 transition-colors"
                >
                  <span>{isBn ? 'সদস্য মডিউলে পর্ষদ পরিচালনা করুন' : 'Manage Structure in Members'}</span>
                  <ArrowRight size={11} />
                </Link>
              )}
            </div>
          </div>

          <p className="text-[11px] text-slate-400 leading-relaxed mb-3">
            {isBn
              ? 'এনএস ফাউন্ডেশনের সাংগঠনিক গঠনতন্ত্র অনুসারে কার্যনির্বাহী পরিষদের সদস্যরা সাধারণ প্রশাসন ও নীতি নির্ধারণে দায়িত্ব পালন করেন। আর্থিক আদায় ও কাস্টডি হেফাজত শুধুমাত্র প্রধান হিসাবরক্ষক ও সহকারী হিসাবরক্ষকের দ্বারা পরিচালিত হয়।'
              : 'Per organizational governance, Executive Committee members oversee policy, audits, and administration, while financial collections and custody are exclusively maintained by designated accountants.'}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {activeBoard.map((bm) => {
              const borderClass =
                bm.role === 'ACCOUNTANT'
                  ? 'border-blue-500/40 ring-1 ring-blue-500/30'
                  : bm.role === 'ASSISTANT_ACCOUNTANT'
                  ? 'border-purple-500/40 ring-1 ring-purple-500/30'
                  : bm.role === 'DIRECTOR'
                  ? 'border-purple-500/20'
                  : bm.role === 'PRESIDENT'
                  ? 'border-emerald-500/20'
                  : 'border-indigo-500/20';

              const displayName = localizeMemberName(bm.memberId?.name, language) || (isBn ? bm.titleBn : bm.titleEn);
              const displayRole = isBn ? bm.titleBn : bm.titleEn;

              return (
                <div key={bm._id} className={`p-2.5 rounded-lg bg-slate-900/90 border text-center ${borderClass}`}>
                  <span className="text-xs font-bold text-white block truncate" data-localization-skip>
                    {displayName}
                  </span>
                  <span className="text-[10px] font-semibold text-indigo-300 uppercase block mt-0.5" data-localization-skip>
                    {displayRole}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

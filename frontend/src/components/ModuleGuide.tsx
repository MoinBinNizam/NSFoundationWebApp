import React, { useState } from 'react';
import { usePreferences } from '../context/PreferencesContext';
import {
  HelpCircle,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
  CheckCircle2,
} from 'lucide-react';

export type ModuleKey =
  | 'DASHBOARD'
  | 'MEMBERS'
  | 'SHARES'
  | 'PAYMENTS'
  | 'DUES'
  | 'CUSTODY'
  | 'INVESTMENTS'
  | 'REINVESTMENTS'
  | 'EXPENSES'
  | 'DISTRIBUTION'
  | 'REPORTING'
  | 'GOVERNANCE'
  | 'AUDIT'
  | 'MIGRATION'
  | 'SETTINGS';

interface GuideSection {
  title: string;
  titleBn: string;
  points: Array<{
    text: string;
    textBn: string;
    highlight?: boolean;
  }>;
}

const MODULE_GUIDES: Record<
  ModuleKey,
  {
    title: string;
    titleBn: string;
    subtitle: string;
    subtitleBn: string;
    badge: string;
    badgeBn: string;
    sections: GuideSection[];
  }
> = {
  DASHBOARD: {
    title: 'Dashboard & Reports Workspace Guide',
    titleBn: 'ড্যাশবোর্ড ও রিপোর্টস ব্যবহারবিধি',
    subtitle: 'Understand society net worth, liquid custody, active investments, and downloadable reports.',
    subtitleBn: 'সমিতির মোট সম্পদ, কাস্টডি তহবিল, বিনিয়োগ এবং রিয়েল-টাইম রিপোর্ট দেখার ও ডাউনলোড করার সহজ নির্দেশিকা।',
    badge: 'Overview & Analytics',
    badgeBn: 'সামগ্রিক চিত্র',
    sections: [
      {
        title: 'What You See Here',
        titleBn: 'এই মডিউলে কী দেখবেন',
        points: [
          {
            text: 'Net Worth = Total Member Collections + Realized Investment Profits - Operating Expenses.',
            textBn: 'মোট নিট সম্পদ = মোট সদস্য জমা + বিনিয়োগ থেকে অর্জিত লাভ - পরিচালন খরচ।',
            highlight: true,
          },
          {
            text: 'Liquid Custody = Live balance held across active Primary & Assistant Accountant custody accounts.',
            textBn: 'তরল কাস্টডি = প্রধান ও সহকারী হিসাবরক্ষকের ব্যাংক, বিকাশ, নগদ ও ক্যাশ অ্যাকাউন্টে থাকা বর্তমান ব্যালেন্স।',
          },
          {
            text: 'Active Capital & Dues = Live principal currently deployed in projects and total outstanding dues of active members.',
            textBn: 'সক্রিয় বিনিয়োগ ও বকেয়া = চলমান প্রকল্পে খাটানো মূলধন এবং সক্রিয় সদস্যদের বর্তমান মোট বকেয়া।',
          },
        ],
      },
      {
        title: 'How to Use',
        titleBn: 'কীভাবে ব্যবহার করবেন',
        points: [
          {
            text: 'Switch between "Dashboard Overview" and "Reports Workspace" tabs to inspect charts or filter/export detailed tables.',
            textBn: 'গ্রাফ ও সারসংক্ষেপ দেখতে "Dashboard Overview" এবং ফিল্টার বা এক্সপোর্ট করতে "Reports Workspace" ট্যাব ব্যবহার করুন।',
          },
          {
            text: 'Use the Year/Month filters to review historical performance or verify current month progress.',
            textBn: 'সাল বা মাস ফিল্টার ব্যবহার করে পূর্ববর্তী বছর বা চলতি মাসের অগ্রগতি যাচাই করুন।',
          },
        ],
      },
    ],
  },
  MEMBERS: {
    title: 'Member Management & Exit Settlements Guide',
    titleBn: 'সদস্য ব্যবস্থাপনা ও রিফান্ড সেটেলমেন্ট গাইড',
    subtitle: 'Add/edit members, assign governing body roles, and settle dropped member refunds cleanly.',
    subtitleBn: 'সদস্য তালিকা, পরিচালনা পর্ষদ নির্ধারণ এবং বাদ পড়া সদস্যদের রিফান্ড পরিশোধ করার সম্পূর্ণ নির্দেশিকা।',
    badge: 'Registry & Exits',
    badgeBn: 'সদস্য ও পর্ষদ',
    sections: [
      {
        title: 'Roster & Governing Body',
        titleBn: 'সদস্য তালিকা ও পরিচালনা পর্ষদ',
        points: [
          {
            text: 'Each active share contributes ৳500/month. Use "Add Member" or "Import CSV" to register new members.',
            textBn: 'প্রতিটি সক্রিয় শেয়ারের মাসিক কিস্তি ৫০০ টাকা। নতুন সদস্য যোগ করতে "Add Member" বা "Import CSV" ব্যবহার করুন।',
          },
          {
            text: 'Manage Director, President, Accountant, Asst. Accountant, GS, and Convener in the "Governing Body" tab.',
            textBn: '"Governing Body" ট্যাব থেকে পরিচালক, সভাপতি, হিসাবরক্ষক, সাধারণ সম্পাদক ও আহ্বায়ক নির্ধারণ ও আপডেট করুন।',
            highlight: true,
          },
        ],
      },
      {
        title: 'Dropped Members & Refunds',
        titleBn: 'বাদ পড়া সদস্য ও রিফান্ড নিয়ম',
        points: [
          {
            text: 'Dropping a member automatically freezes future monthly dues to ৳0.00.',
            textBn: 'কোনো সদস্যকে বাদ (Drop) দিলে তার ভবিষ্যৎ মাসিক বকেয়া স্বয়ংক্রিয়ভাবে ৳০.০০ হয়ে যায়।',
          },
          {
            text: 'Record exit refunds from the "Dropped Exits" tab by choosing the disbursing custody account and uploading the voucher.',
            textBn: 'রিফান্ড পরিশোধ করতে "Dropped Exits" ট্যাবে গিয়ে কোন কাস্টডি অ্যাকাউন্ট থেকে টাকা দেওয়া হচ্ছে তা সিলেক্ট করে ভাউচার আপলোড করুন।',
            highlight: true,
          },
        ],
      },
    ],
  },
  SHARES: {
    title: 'Shares & Annual Account Management Guide',
    titleBn: 'শেয়ার ও বার্ষিক হিসাব ব্যবস্থাপনা গাইড',
    subtitle: 'Track member share counts, post-2024 share locks, and peer-to-peer share transfers.',
    subtitleBn: 'সদস্যদের শেয়ার সংখ্যা, ২০২৪ পরবর্তী শেয়ার লক এবং সদস্যদের মধ্যে শেয়ার হস্তান্তর পরিচালনার নির্দেশিকা।',
    badge: 'Share Positions',
    badgeBn: 'শেয়ার ও মূলধন',
    sections: [
      {
        title: 'How Shares Work',
        titleBn: 'শেয়ার পরিচালনার নিয়ম',
        points: [
          {
            text: 'Share count determines each member’s monthly obligation (Shares × ৳500) and year-end profit share.',
            textBn: 'শেয়ার সংখ্যার ওপর ভিত্তি করে সদস্যের মাসিক কিস্তি (শেয়ার × ৫০০ টাকা) এবং বছর শেষের মুনাফা নির্ধারিত হয়।',
            highlight: true,
          },
          {
            text: 'Use "Adjust Shares" for approved share additions/reductions with an effective month and audit reason.',
            textBn: 'অনুমোদিত শেয়ার বাড়াতে বা কমাতে কার্যকর মাস ও কারণ উল্লেখ করে "Adjust Shares" ব্যবহার করুন।',
          },
        ],
      },
      {
        title: 'Peer Share Transfers',
        titleBn: 'শেয়ার হস্তান্তর (Transfer)',
        points: [
          {
            text: 'Use "Transfer Shares" to move shares from an exiting or reducing member to another member with a full audit trail.',
            textBn: 'একজন সদস্যের শেয়ার অন্য সদস্যের নামে স্থানান্তর করতে "Transfer Shares" ব্যবহার করুন; এতে পূর্ণ অডিট রেকর্ড সংরক্ষিত থাকে।',
          },
        ],
      },
    ],
  },
  PAYMENTS: {
    title: 'Contributions & Payments Guide',
    titleBn: 'সঞ্চয় কিস্তি সংগ্রহ ও পেমেন্ট রসিদ গাইড',
    subtitle: 'Collect member installments, scan receipts via OCR, and verify accountant custody alignment.',
    subtitleBn: 'সদস্যদের মাসিক কিস্তি সংগ্রহ, রসিদ স্ক্যান (OCR) এবং হিসাবরক্ষক-ভিত্তিক কালেকশন যাচাইয়ের নির্দেশিকা।',
    badge: 'Collections & OCR',
    badgeBn: 'আদায় ও রসিদ',
    sections: [
      {
        title: 'How to Collect a Payment',
        titleBn: 'কীভাবে পেমেন্ট এন্ট্রি দেবেন',
        points: [
          {
            text: 'Click "Collect Payment", select the member (you will see their total society dues), choose your custody account, and enter the amount.',
            textBn: '"Collect Payment" বাটনে ক্লিক করে সদস্য সিলেক্ট করুন (সদস্যের মোট বকেয়া দেখতে পাবেন), আপনার কাস্টডি অ্যাকাউন্ট নির্বাচন করে টাকার পরিমাণ দিন।',
            highlight: true,
          },
          {
            text: 'Accountant Isolation: Primary & Assistant Accountants only see and record into their own custody accounts; Admin sees all.',
            textBn: 'হিসাবরক্ষক প্রাইভেসি: প্রধান ও সহকারী হিসাবরক্ষক কেবল নিজ নিজ আদায় ও কাস্টডি অ্যাকাউন্ট দেখতে ও সিলেক্ট করতে পারবেন; অ্যাডমিন সব দেখবেন।',
            highlight: true,
          },
        ],
      },
      {
        title: 'Auto-Allocation & Receipt Tools',
        titleBn: 'অটো-অ্যালোকেশন ও রসিদ সুবিধা',
        points: [
          {
            text: 'Payments automatically settle unpaid penalties/cashout charges first, then oldest monthly principal, then advance.',
            textBn: 'জমাকৃত টাকা প্রথমে বকেয়া জরিমানা ও ক্যাশআউট চার্জ, এরপর পুরোনো মাসের মূল কিস্তি এবং অতিরিক্ত টাকা অ্যাডভান্স হিসেবে সমন্বয় করে।',
          },
          {
            text: 'Use "Upload Receipt (OCR)" to auto-read bank/bKash/Nagad screenshots or print/share official invoices.',
            textBn: 'ব্যাংক বা মোবাইল ব্যাংকিং স্ক্রিনশট থেকে স্বয়ংক্রিয় তথ্য পড়তে "Upload Receipt (OCR)" এবং রসিদ ডাউনলোড করতে ইনভয়েস বাটন ব্যবহার করুন।',
          },
        ],
      },
    ],
  },
  DUES: {
    title: 'Outstanding Dues & Member Notices Guide',
    titleBn: 'বকেয়া হিসাব ও সদস্য নোটিশ গাইড',
    subtitle: 'Review active member arrears, late penalties, cashout dues, and send WhatsApp/Messenger reminders.',
    subtitleBn: 'সক্রিয় সদস্যদের বকেয়া কিস্তি, জরিমানা, ক্যাশআউট বকেয়া দেখা এবং হোয়াটসঅ্যাপ/মেসেঞ্জার নোটিশ পাঠানোর নির্দেশিকা।',
    badge: 'Dues & Notices',
    badgeBn: 'বকেয়া ও নোটিশ',
    sections: [
      {
        title: 'Understanding Dues Breakdown',
        titleBn: 'বকেয়া হিসাবের ব্যাখ্যা',
        points: [
          {
            text: 'Dues are shown across all society collections for each active member so any accountant can verify exact arrears before collecting.',
            textBn: 'একজন সদস্যের মোট বকেয়া (মূল কিস্তি + জরিমানা + ক্যাশআউট) সমিতির সামগ্রিক হিসাবে দেখানো হয়, যাতে যেকোনো হিসাবরক্ষক সঠিক বকেয়া যাচাই করতে পারেন।',
            highlight: true,
          },
          {
            text: 'Dropped members are automatically excluded (৳0.00 dues).',
            textBn: 'বাদ পড়া সদস্যদের বকেয়া স্বয়ংক্রিয়ভাবে বাদ দেওয়া হয় (৳০.০০)।',
          },
        ],
      },
      {
        title: 'Sending Reminders',
        titleBn: 'কীভাবে নোটিশ পাঠাবেন',
        points: [
          {
            text: 'Click "Group Notice" to copy a formatted Bengali/English summary for WhatsApp/Messenger, or inspect individual member breakdowns.',
            textBn: 'সবার বকেয়ার তালিকা কপি করে গ্রুপে দিতে "Group Notice" ব্যবহার করুন, অথবা নির্দিষ্ট সদস্যের বিস্তারিত বকেয়া দেখুন।',
          },
        ],
      },
    ],
  },
  CUSTODY: {
    title: 'Accountant Custody & Transfers Guide',
    titleBn: 'হিসাবরক্ষক কাস্টডি ও তহবিল স্থানান্তর গাইড',
    subtitle: 'Monitor real-time derived custody balances and transfer funds between accountant accounts.',
    subtitleBn: 'হিসাবরক্ষকদের ব্যাংক/বিকাশ/নগদ ব্যালেন্স পর্যবেক্ষণ এবং এক অ্যাকাউন্ট থেকে অন্য অ্যাকাউন্টে ফান্ড ট্রান্সফারের নির্দেশিকা।',
    badge: 'Custody & Transfers',
    badgeBn: 'কাস্টডি ও ট্রান্সফার',
    sections: [
      {
        title: 'Live Derived Balances',
        titleBn: 'ব্যালেন্স যেভাবে হিসাব হয়',
        points: [
          {
            text: 'Balance = Opening + Collections + Investment Returns + Transfers In - Investments - Expenses - Refunds - Transfers Out.',
            textBn: 'ব্যালেন্স = প্রারম্ভিক + আদায় + বিনিয়োগ রিটার্ন + প্রাপ্ত ট্রান্সফার - বিনিয়োগ - খরচ - রিফান্ড - প্রদত্ত ট্রান্সফার।',
            highlight: true,
          },
          {
            text: 'Scoped View: Each accountant sees only their own custody cards, movements, and source accounts.',
            textBn: 'নিজস্ব নিরাপত্তা: প্রত্যেক হিসাবরক্ষক কেবল নিজের কাস্টডি ব্যালেন্স ও লেনদেনের ইতিহাস দেখতে পারবেন।',
          },
        ],
      },
      {
        title: 'How to Transfer Funds',
        titleBn: 'ফান্ড ট্রান্সফার করার নিয়ম',
        points: [
          {
            text: 'Click "Transfer Funds": your own Source Account is selected on the sending side, and you can pick the receiving accountant’s Destination Account.',
            textBn: '"Transfer Funds" ক্লিক করে নিজের সোর্স অ্যাকাউন্ট থেকে প্রাপক হিসাবরক্ষকের গন্তব্য অ্যাকাউন্ট নির্বাচন করে ফান্ড স্থানান্তর করুন।',
            highlight: true,
          },
        ],
      },
    ],
  },
  INVESTMENTS: {
    title: 'Investments & Co-Funding Guide',
    titleBn: 'প্রকল্প বিনিয়োগ, যৌথ অর্থায়ন ও রিটার্ন গাইড',
    subtitle: 'Create projects, fund from one or multiple custody accounts, and record maturity or installment returns.',
    subtitleBn: 'নতুন প্রকল্প তৈরি, একক বা যৌথ কাস্টডি থেকে অর্থায়ন এবং কিস্তি বা চূড়ান্ত মুনাফা ফেরত রেকর্ড করার নির্দেশিকা।',
    badge: 'Portfolio & ROI',
    badgeBn: 'বিনিয়োগ ও মুনাফা',
    sections: [
      {
        title: 'Funding & Co-Investment',
        titleBn: 'বিনিয়োগ ও যৌথ অর্থায়ন নিয়ম',
        points: [
          {
            text: 'Use "New Project" + "Fund Project" to deploy capital from your custody account. Multiple accountants can co-fund the same project.',
            textBn: '"New Project" এবং "Fund Project" দিয়ে আপনার কাস্টডি থেকে মূলধন বিনিয়োগ করুন। প্রয়োজনে একাধিক হিসাবরক্ষক যৌথভাবে অর্থায়ন করতে পারবেন।',
            highlight: true,
          },
          {
            text: 'Scoped Accountants see projects they funded, including both total project capital and their own contribution share.',
            textBn: 'হিসাবরক্ষক তার অর্থায়নকৃত প্রকল্পে মোট মূলধনের পাশাপাশি নিজের বিনিয়োগের অংশ আলাদাভাবে দেখতে পাবেন।',
          },
        ],
      },
      {
        title: 'Recording Returns & Installments',
        titleBn: 'মুনাফা ও কিস্তি ফেরত এন্ট্রি',
        points: [
          {
            text: 'Use "Record Installment" for partial/batch ROI returns (e.g., Hungry Birds) or "Record Return" upon full project maturity.',
            textBn: 'আংশিক বা কিস্তি রিটার্ন এন্ট্রি দিতে "Record Installment" এবং প্রকল্প শেষে পূর্ণ মূলধন ও লাভ ফেরত নিতে "Record Return" ব্যবহার করুন।',
            highlight: true,
          },
        ],
      },
    ],
  },
  REINVESTMENTS: {
    title: 'Project Wallets & Reinvestment Guide',
    titleBn: 'প্রজেক্ট ওয়ালেট ও পুনঃবিনিয়োগ গাইড',
    subtitle: 'Track external partner wallets, reinvest retained profits, or liquidate back to accountant custody.',
    subtitleBn: 'পার্টনার ওয়ালেটে থাকা অর্থ, মুনাফা থেকে পুনঃবিনিয়োগ এবং কাস্টডিতে টাকা ফেরত আনার নির্দেশিকা।',
    badge: 'Wallet Lineage',
    badgeBn: 'পুনঃবিনিয়োগ',
    sections: [
      {
        title: 'Partner Wallets vs Custody',
        titleBn: 'ওয়ালেট ও কাস্টডির পার্থক্য',
        points: [
          {
            text: 'When returns stay with an external partner (e.g., GrowUp), they are tracked in Organization Wallets without inflating accountant cash.',
            textBn: 'প্রকল্পের টাকা পার্টনারের কাছে জমা থাকলে তা Organization Wallet-এ থাকে—এতে হিসাবরক্ষকের হাতে থাকা নগদ ক্যাশ বাড়ে না।',
            highlight: true,
          },
        ],
      },
      {
        title: 'Reinvesting or Liquidating',
        titleBn: 'কীভাবে পুনঃবিনিয়োগ বা ক্যাশ করবেন',
        points: [
          {
            text: 'Reinvest wallet funds into a new project to preserve chain lineage, or liquidate to an accountant custody account when cash is received.',
            textBn: 'ওয়ালেটের টাকা দিয়ে নতুন প্রকল্প চালু করতে Reinvest ব্যবহার করুন, অথবা নগদ ফেরত পেলে কাস্টডিতে Liquidate করুন।',
          },
        ],
      },
    ],
  },
  EXPENSES: {
    title: 'Operating Expenses & Vouchers Guide',
    titleBn: 'পরিচালন ব্যয় ও ভাউচার ব্যবস্থাপনা গাইড',
    subtitle: 'Record operational costs from your custody account with category, date, and voucher notes.',
    subtitleBn: 'অফিস, যাতায়াত, ব্যাংক চার্জ ও সভার খরচ সঠিক খাত ও কাস্টডি অ্যাকাউন্টসহ রেকর্ড করার নির্দেশিকা।',
    badge: 'Operational Vouchers',
    badgeBn: 'খরচ ও ভাউচার',
    sections: [
      {
        title: 'How to Record an Expense',
        titleBn: 'খরচ এন্ট্রির নিয়ম',
        points: [
          {
            text: 'Click "Record expense", choose the category, date, amount, and the disbursing custody account with sufficient balance.',
            textBn: '"Record expense" ক্লিক করে খরচের খাত, তারিখ, পরিমাণ এবং পর্যাপ্ত ব্যালেন্স থাকা কাস্টডি অ্যাকাউন্ট নির্বাচন করুন।',
            highlight: true,
          },
          {
            text: 'Expenses are never mixed with investments, member refunds, or inter-account transfers.',
            textBn: 'পরিচালন খরচ কখনোই বিনিয়োগ, সদস্য রিফান্ড বা ফান্ড ট্রান্সফারের সাথে মেশানো হয় না।',
          },
        ],
      },
    ],
  },
  DISTRIBUTION: {
    title: 'Final Distribution & Annual Settlement Guide',
    titleBn: 'চূড়ান্ত মুনাফা বণ্টন ও বার্ষিক নিষ্পত্তি গাইড',
    subtitle: 'Preview annual surplus, generate draft payout batches, and finalize member profit distributions.',
    subtitleBn: 'বার্ষিক নিট মুনাফা হিসাব, খসড়া বণ্টন ব্যাচ তৈরি এবং সদস্যদের চূড়ান্ত লভ্যাংশ নিষ্পত্তির নির্দেশিকা।',
    badge: 'Annual Payouts',
    badgeBn: 'চূড়ান্ত বণ্টন',
    sections: [
      {
        title: 'How Distribution Works',
        titleBn: 'বণ্টন প্রক্রিয়ার ধাপসমূহ',
        points: [
          {
            text: 'Review the live preview based on active shares, realized profits, expenses, and service charges.',
            textBn: 'সক্রিয় শেয়ার, অর্জিত মুনাফা, খরচ ও সার্ভিস চার্জ অনুযায়ী স্বয়ংক্রিয় প্রিভিউ যাচাই করুন।',
            highlight: true,
          },
          {
            text: 'Click "Generate Draft Batch" to save a reviewable payout schedule before board approval and finalization.',
            textBn: 'বোর্ডের অনুমোদনের আগে খসড়া তালিকা তৈরি করতে "Generate Draft Batch" ব্যবহার করুন এবং যাচাই শেষে চূড়ান্ত করুন।',
          },
        ],
      },
    ],
  },
  REPORTING: {
    title: 'Statements, Reports & Audit Pack Guide',
    titleBn: 'স্টেটমেন্ট, রিপোর্ট ও অডিট প্যাক গাইড',
    subtitle: 'Select a reporting year and download member statements, monthly matrices, and full audit packs.',
    subtitleBn: 'বছর নির্বাচন করে সদস্য স্টেটমেন্ট, মাসিক কালেকশন ম্যাট্রিক্স এবং সম্পূর্ণ অডিট রিপোর্ট ডাউনলোড করার নির্দেশিকা।',
    badge: 'Exports & Statements',
    badgeBn: 'রিপোর্ট ও এক্সপোর্ট',
    sections: [
      {
        title: 'How to Export Reports',
        titleBn: 'রিপোর্ট ডাউনলোডের নিয়ম',
        points: [
          {
            text: 'Use the Year selector at the top-right to switch between 2024, 2025, 2026, or any active year.',
            textBn: 'উপরের ডানপাশের Year ফিল্টার থেকে ২০২৪, ২০২৫, ২০২৬ বা কাঙ্ক্ষিত বছর নির্বাচন করুন।',
            highlight: true,
          },
          {
            text: 'Export individual member statements, full collection matrices, and custody summaries in PDF/CSV/image format.',
            textBn: 'সদস্যদের ব্যক্তিগত স্টেটমেন্ট, মাসিক কালেকশন শিট এবং কাস্টডি সারসংক্ষেপ প্রিন্ট বা ডাউনলোড করুন।',
          },
        ],
      },
    ],
  },
  GOVERNANCE: {
    title: 'Annual Closing, Policy & Member Exit Guide',
    titleBn: 'বার্ষিক ক্লোজিং, নীতিমালা ও সদস্য বহির্গমন গাইড',
    subtitle: 'Manage foundation constitution policies, lock closed financial years, and audit exit rules.',
    subtitleBn: 'সমিতির নীতিমালা হালনাগাদ, বছর শেষে হিসাব লক (Freeze) করা এবং সদস্য বিদায় নীতি পরিচালনার নির্দেশিকা।',
    badge: 'Governance & Policy',
    badgeBn: 'নীতিমালা ও ক্লোজিং',
    sections: [
      {
        title: 'Policy & Year Locking',
        titleBn: 'নীতিমালা ও বছর লক করার নিয়ম',
        points: [
          {
            text: 'Every policy update requires a documented reason and preserves version history in the audit log.',
            textBn: 'নীতিমালায় যেকোনো পরিবর্তন করলে কারণ উল্লেখ করা বাধ্যতামূলক এবং পূর্বের সংস্করণ অডিট লগে সংরক্ষিত থাকে।',
          },
          {
            text: 'Annual Closing freezes verified financial years so historical ledgers cannot be altered accidentally.',
            textBn: 'বার্ষিক ক্লোজিং সম্পন্ন হলে সংশ্লিষ্ট বছরের হিসাব লক হয়ে যায় যাতে কোনো পুরোনো তথ্য পরিবর্তন না হয়।',
            highlight: true,
          },
        ],
      },
    ],
  },
  AUDIT: {
    title: 'Audit & Security Log Guide',
    titleBn: 'অডিট ও নিরাপত্তা লগ গাইড',
    subtitle: 'Inspect append-only system activity logs and run automated financial integrity checks.',
    subtitleBn: 'সিস্টেমের অপরিবর্তনীয় অডিট লগ দেখা এবং স্বয়ংক্রিয় আর্থিক অখণ্ডতা (Integrity Check) যাচাই করার নির্দেশিকা।',
    badge: 'Security & Integrity',
    badgeBn: 'অডিট ও নিরাপত্তা',
    sections: [
      {
        title: 'How to Verify System Integrity',
        titleBn: 'সিস্টেম অডিট করার নিয়ম',
        points: [
          {
            text: 'Click "Run System Integrity Audit" to verify custody conservation, payment allocations, and ledger balances.',
            textBn: 'কাস্টডি ব্যালেন্স, পেমেন্ট বরাদ্দ ও লেজার সঠিক আছে কিনা তা পরীক্ষা করতে "Run System Integrity Audit" বাটনে ক্লিক করুন।',
            highlight: true,
          },
          {
            text: 'Search or filter the append-only log by action, user, or entity to trace every financial or RBAC change.',
            textBn: 'যেকোনো আর্থিক বা অনুমোদন পরিবর্তন খুঁজতে অ্যাকশন, ইউজার বা তারিখ অনুযায়ী লগ ফিল্টার করুন।',
          },
        ],
      },
    ],
  },
  MIGRATION: {
    title: 'Historical Migration & Database Sync Guide',
    titleBn: 'ঐতিহাসিক ডাটা মাইগ্রেশন ও ডাটাবেস সিঙ্ক গাইড',
    subtitle: 'Preview, dry-run, and safely synchronize historical workbook sheets into MongoDB.',
    subtitleBn: 'পূর্ববর্তী বছরের এক্সেল শিট থেকে নিরাপদে প্রিভিউ, ড্রাই-রান এবং ডাটাবেসে তথ্য সিঙ্ক করার নির্দেশিকা।',
    badge: 'Migration Engine',
    badgeBn: 'ডাটা মাইগ্রেশন',
    sections: [
      {
        title: 'Safe Sync Workflow',
        titleBn: 'নিরাপদ সিঙ্ক ধাপসমূহ',
        points: [
          {
            text: 'Always run "Preview / Dry Run" before syncing to verify member counts, totals, and duplicate protection.',
            textBn: 'ডাটা সিঙ্ক করার আগে সর্বদা প্রিভিউ দেখে সদস্য সংখ্যা, মোট টাকা ও ডুপ্লিকেট সুরক্ষা যাচাই করুন।',
            highlight: true,
          },
          {
            text: 'Once historical setup is complete, use "Mark Migration Done & Hide Module" to keep the sidebar clean.',
            textBn: 'মাইগ্রেশন সম্পন্ন হলে সাইডবার পরিষ্কার রাখতে "Mark Migration Done & Hide Module" ব্যবহার করতে পারেন।',
          },
        ],
      },
    ],
  },
  SETTINGS: {
    title: 'Settings, Financial Rules & RBAC Guide',
    titleBn: 'সেটিংস, আর্থিক নিয়ম ও ইউজার RBAC গাইড',
    subtitle: 'Configure penalty/share rules, manage user accounts, and assign module-wise RBAC permissions.',
    subtitleBn: 'জরিমানা ও শেয়ার নীতি, ইউজার অ্যাকাউন্ট তৈরি এবং ইউজার ও রোল-ভিত্তিক মডিউল এক্সেস (RBAC) নিয়ন্ত্রণের নির্দেশিকা।',
    badge: 'Admin & RBAC',
    badgeBn: 'সেটিংস ও RBAC',
    sections: [
      {
        title: 'User-Wise & Role-Wise RBAC Control',
        titleBn: 'ইউজার-ভিত্তিক RBAC নিয়ন্ত্রণ',
        points: [
          {
            text: 'Admin has full access and can enable/disable View, Create, Edit, or Approve permissions per user and per role.',
            textBn: 'অ্যাডমিন সকল মডিউলের পূর্ণ এক্সেস রাখেন এবং প্রতিটি ইউজার বা রোলের জন্য View, Create, Edit ও Approve অনুমতি নিয়ন্ত্রণ করতে পারেন।',
            highlight: true,
          },
          {
            text: 'Use the User Access Control section to customize individual permissions for Primary Accountant, Assistant Accountant, Investment Moderator, or Members.',
            textBn: 'প্রধান হিসাবরক্ষক, সহকারী হিসাবরক্ষক, ইনভেস্টমেন্ট মডারেটর বা সাধারণ সদস্যের জন্য আলাদাভাবে মডিউল এক্সেস নির্ধারণ করুন।',
          },
        ],
      },
    ],
  },
};

interface ModuleGuideProps {
  moduleKey: ModuleKey;
  defaultOpen?: boolean;
  children?: React.ReactNode;
}

export const ModuleGuide: React.FC<ModuleGuideProps> = ({ moduleKey, defaultOpen = false, children }) => {
  const { language } = usePreferences();
  const isBn = language === 'bn';
  const guide = MODULE_GUIDES[moduleKey];

  // By default all guides start collapsed (hidden)
  const [isOpen, setIsOpen] = useState<boolean>(defaultOpen);

  const toggle = () => {
    setIsOpen((prev) => !prev);
  };

  if (!guide) return null;

  // When collapsed: sleek compact trigger bar that takes minimal space
  if (!isOpen) {
    return (
      <div
        onClick={toggle}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            toggle();
          }
        }}
        className="rounded-xl border border-blue-500/20 bg-gradient-to-r from-blue-950/30 via-slate-900/40 to-slate-950/60 hover:from-blue-950/40 hover:via-slate-900/60 hover:to-slate-950/80 px-3.5 sm:px-4 py-2.5 shadow-sm backdrop-blur-md transition-all cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-4 group"
        title={isBn ? 'ব্যবহারবিধি ও নির্দেশিকা দেখতে ক্লিক করুন' : 'Click to show guide & instructions'}
      >
        <div className="flex items-start sm:items-center gap-2.5 min-w-0">
          <div className="p-1.5 rounded-lg bg-blue-500/10 text-blue-400 border border-blue-500/20 group-hover:scale-105 transition-transform shrink-0 mt-0.5 sm:mt-0">
            <HelpCircle size={15} />
          </div>
          <span className="text-xs font-bold text-slate-200 group-hover:text-white transition-colors leading-snug break-words">
            {isBn ? guide.titleBn : guide.title}
          </span>
          <span className="hidden sm:inline-flex items-center justify-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/15 text-blue-300 border border-blue-500/25 uppercase tracking-wider shrink-0 whitespace-nowrap leading-none">
            {isBn ? guide.badgeBn : guide.badge}
          </span>
        </div>

        <div className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold text-blue-300 bg-blue-500/10 group-hover:bg-blue-500/20 border border-blue-500/30 transition shadow-sm shrink-0 whitespace-nowrap self-end sm:self-auto">
          <span>{isBn ? 'ব্যবহারবিধি ও নির্দেশিকা' : 'Show Guide'}</span>
          <ChevronDown size={14} className="group-hover:translate-y-0.5 transition-transform" />
        </div>
      </div>
    );
  }

  // When expanded: full interactive command center guide
  return (
    <div className="rounded-2xl border border-blue-500/30 bg-gradient-to-r from-blue-950/40 via-slate-900/50 to-slate-950/70 p-4 sm:p-5 shadow-lg backdrop-blur-md transition-all mb-4 animate-in fade-in slide-in-from-top-2">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2.5 rounded-xl bg-blue-500/15 text-blue-400 border border-blue-500/30 shadow-inner shrink-0">
            <HelpCircle size={20} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm sm:text-base font-bold text-white tracking-tight">
                {isBn ? guide.titleBn : guide.title}
              </h3>
              <span className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/15 text-blue-300 border border-blue-500/30 uppercase tracking-wider shrink-0 whitespace-nowrap leading-none">
                {isBn ? guide.badgeBn : guide.badge}
              </span>
            </div>
            <p className="text-xs text-gray-400 mt-0.5 max-w-2xl">
              {isBn ? guide.subtitleBn : guide.subtitle}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={toggle}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-slate-300 bg-slate-800/80 hover:bg-slate-700 border border-slate-600 transition shadow-sm shrink-0 whitespace-nowrap"
        >
          <span>{isBn ? 'গাইড লুকান' : 'Hide Guide'}</span>
          <ChevronUp size={15} />
        </button>
      </div>

      <div className="mt-4 pt-4 border-t border-white/10 grid grid-cols-1 md:grid-cols-2 gap-4">
        {guide.sections.map((sec, idx) => (
          <div
            key={idx}
            className="rounded-xl border border-white/5 bg-slate-950/50 p-3.5 space-y-2.5 hover:border-white/10 transition-colors"
          >
            <h4 className="text-xs font-bold text-blue-300 uppercase tracking-wider flex items-center gap-1.5">
              <ShieldCheck size={14} className="text-blue-400 shrink-0" />
              <span>{isBn ? sec.titleBn : sec.title}</span>
            </h4>
            <ul className="space-y-2 text-xs">
              {sec.points.map((pt, pIdx) => (
                <li
                  key={pIdx}
                  className={`flex items-start gap-2 p-1.5 rounded-lg ${
                    pt.highlight
                      ? 'bg-blue-500/10 border border-blue-500/20 text-blue-100 font-medium'
                      : 'text-gray-300'
                  }`}
                >
                  <CheckCircle2
                    size={14}
                    className={`shrink-0 mt-0.5 ${
                      pt.highlight ? 'text-emerald-400' : 'text-blue-400'
                    }`}
                  />
                  <span className="leading-relaxed">{isBn ? pt.textBn : pt.text}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {children && (
        <div className="mt-4 pt-4 border-t border-white/10">
          {children}
        </div>
      )}
    </div>
  );
};

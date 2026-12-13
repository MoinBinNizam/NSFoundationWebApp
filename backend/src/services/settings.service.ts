import { SystemConfig } from '../models/SystemConfig.js';
import { AuditLog } from '../models/AuditLog.js';
import { IUser, UserRole, MemberDesignation } from '../types/models.js';
import { createError } from '../middlewares/error.js';
import { HydratedDocument } from 'mongoose';
import { GatewayRate } from '../models/GatewayRate.js';
import { CustodyChannel } from '../types/models.js';
import { ModulePermission } from '../models/ModulePermission.js';
import { User } from '../models/User.js';

export const MONTHLY_SHARE_VALUE_KEY = 'MONTHLY_SHARE_VALUE';
export const DEFAULT_MONTHLY_SHARE_VALUE = 500;
export const DEFAULT_OPERATIONAL_END_YEAR = 2028;
export const MEMBER_TRANSPARENCY_KEY = 'MEMBER_TRANSPARENCY';
export const ORGANIZATION_LOGO_KEY = 'ORGANIZATION_LOGO';
export type MemberTransparencySettings = {
  showCollections: boolean;
  showExpenses: boolean;
  showInvestmentProjects: boolean;
  showRealizedProfit: boolean;
  showExpectedProfit: boolean;
  allowAnnualProfitLossDownload: boolean;
};
export const DEFAULT_MEMBER_TRANSPARENCY: MemberTransparencySettings = {
  showCollections: true,
  showExpenses: true,
  showInvestmentProjects: true,
  showRealizedProfit: true,
  showExpectedProfit: true,
  allowAnnualProfitLossDownload: true,
};
const DEFAULT_GATEWAY_RATES = [
  { channel: CustodyChannel.BKASH, cashoutRatePercentage: 1.85, fixedFee: 0, roundingIncrement: 0, description: 'Standard bKash agent cash-out rate; exact calculated charge without rounding.' },
  { channel: CustodyChannel.NAGAD, cashoutRatePercentage: 1.49, fixedFee: 0, roundingIncrement: 0, description: 'Nagad app cash-out rate; exact calculated charge without rounding.' },
  { channel: CustodyChannel.BANK, cashoutRatePercentage: 0, fixedFee: 0, roundingIncrement: 0, description: 'Incoming Islami Bank / CellFin transfers carry no cash-out charge.' },
  { channel: CustodyChannel.CASH, cashoutRatePercentage: 0, fixedFee: 0, roundingIncrement: 0, description: 'Direct physical cash handover carries no cash-out charge.' },
] as const;

/** The active monthly contribution amount for one organization share. */
export async function getMonthlyShareValue(): Promise<number> {
  const config = await SystemConfig.findOne({ key: MONTHLY_SHARE_VALUE_KEY }).lean();
  return config && typeof config.value === 'number' ? config.value : DEFAULT_MONTHLY_SHARE_VALUE;
}

export async function getMonthlyShareSetting() {
  const config = await SystemConfig.findOne({ key: MONTHLY_SHARE_VALUE_KEY }).lean();
  return {
    value: config && typeof config.value === 'number' ? config.value : DEFAULT_MONTHLY_SHARE_VALUE,
    description: config?.description || 'Monthly payable amount for one organization share.',
    updatedAt: config?.updatedAt || null,
    isDefault: !config,
  };
}

/** Public organization branding so authentication screens and receipts are consistent on every device. */
export async function getOrganizationLogo(): Promise<string | null> {
  const config = await SystemConfig.findOne({ key: ORGANIZATION_LOGO_KEY }).lean();
  return config && typeof config.value === 'string' ? config.value : null;
}

export async function saveOrganizationLogo(
  logoDataUrl: string | null,
  actingUser: HydratedDocument<IUser>,
  meta?: { ip?: string; userAgent?: string }
) {
  if (logoDataUrl !== null && (!/^data:image\/(png|jpe?g|webp|svg\+xml);base64,[a-z0-9+/=]+$/i.test(logoDataUrl) || logoDataUrl.length > 2_800_000)) {
    throw createError('Organization logo must be a PNG, JPEG, WebP, or SVG image smaller than 2 MB.', 400);
  }
  const before = await SystemConfig.findOne({ key: ORGANIZATION_LOGO_KEY }).lean();
  const config = await SystemConfig.findOneAndUpdate(
    { key: ORGANIZATION_LOGO_KEY },
    { value: logoDataUrl, description: 'Organization-wide logo for application headers, authentication, and receipts.', updatedBy: actingUser._id },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  await AuditLog.create({
    performedBy: actingUser._id,
    action: 'UPDATE_ORGANIZATION_LOGO',
    entityName: 'SystemConfig',
    entityId: config._id,
    beforeState: before || null,
    afterState: config.toObject(),
    reason: logoDataUrl ? 'Updated organization-wide logo.' : 'Removed organization-wide logo.',
    ipAddress: meta?.ip,
    userAgent: meta?.userAgent,
  });
  return getOrganizationLogo();
}

/** Changes the organization-wide share amount and records a complete audit trail. */
export async function saveMonthlyShareValue(
  value: number,
  actingUser: HydratedDocument<IUser>,
  meta?: { ip?: string; userAgent?: string }
) {
  if (!Number.isFinite(value) || value <= 0 || value > 1_000_000) {
    throw createError('Share amount must be a positive value no greater than BDT 1,000,000.', 400);
  }

  const before = await SystemConfig.findOne({ key: MONTHLY_SHARE_VALUE_KEY }).lean();
  const config = await SystemConfig.findOneAndUpdate(
    { key: MONTHLY_SHARE_VALUE_KEY },
    {
      value: Math.round(value * 100) / 100,
      description: 'Monthly payable amount for one organization share.',
      updatedBy: actingUser._id,
    },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );

  await AuditLog.create({
    performedBy: actingUser._id,
    action: 'UPDATE_ORGANIZATION_SHARE_AMOUNT',
    entityName: 'SystemConfig',
    entityId: config._id,
    beforeState: before || null,
    afterState: config.toObject(),
    reason: `Organization monthly share amount set to BDT ${config.value}.`,
    ipAddress: meta?.ip,
    userAgent: meta?.userAgent,
  });

  return config;
}

/** Returns editable live gateway rules, including safe defaults before a rule is saved. */
export async function getGatewayRateSettings() {
  const savedRates = await GatewayRate.find().sort({ channel: 1, effectiveFrom: -1 }).lean();
  const latestByChannel = new Map<string, (typeof savedRates)[number]>();
  for (const rate of savedRates) {
    if (!latestByChannel.has(rate.channel)) latestByChannel.set(rate.channel, rate);
  }
  return DEFAULT_GATEWAY_RATES.map((fallback) => {
    const saved = latestByChannel.get(fallback.channel);
    return saved
      ? { ...saved, roundingIncrement: saved.roundingIncrement ?? 0, isDefault: false }
      : { ...fallback, _id: `default-${fallback.channel}`, effectiveFrom: null, isDefault: true };
  });
}

export async function getGatewayRateForChannel(channel: CustodyChannel, at: Date = new Date()) {
  const saved = await GatewayRate.findOne({ channel, effectiveFrom: { $lte: at } }).sort({ effectiveFrom: -1 }).lean();
  if (saved) return { ...saved, roundingIncrement: saved.roundingIncrement ?? 0 };
  return DEFAULT_GATEWAY_RATES.find((rate) => rate.channel === channel) || {
    channel,
    cashoutRatePercentage: 0,
    fixedFee: 0,
    roundingIncrement: 0,
    description: 'No cash-out charge rule configured.',
  };
}

export async function saveGatewayRate(
  input: { channel: CustodyChannel; cashoutRatePercentage: number; fixedFee?: number; roundingIncrement?: number; description?: string },
  actingUser: HydratedDocument<IUser>,
  meta?: { ip?: string; userAgent?: string }
) {
  if (!Object.values(CustodyChannel).includes(input.channel)) throw createError('A valid gateway channel is required.', 400);
  if (!Number.isFinite(input.cashoutRatePercentage) || input.cashoutRatePercentage < 0 || input.cashoutRatePercentage > 100) throw createError('Gateway percentage must be between 0 and 100.', 400);
  if (!Number.isFinite(Number(input.fixedFee || 0)) || Number(input.fixedFee || 0) < 0) throw createError('Fixed fee cannot be negative.', 400);
  const increment = Number(input.roundingIncrement ?? 0);
  if (!Number.isInteger(increment) || increment < 0 || increment > 1000) throw createError('Rounding increment must be a whole amount between BDT 0 and 1,000.', 400);

  const before = await GatewayRate.findOne({ channel: input.channel }).sort({ effectiveFrom: -1 }).lean();
  const rate = await GatewayRate.findOneAndUpdate(
    { channel: input.channel },
    { channel: input.channel, cashoutRatePercentage: input.cashoutRatePercentage, fixedFee: Number(input.fixedFee || 0), roundingIncrement: increment, description: input.description?.trim() || '' },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  await AuditLog.create({
    performedBy: actingUser._id,
    action: 'UPDATE_GATEWAY_CASHOUT_RULE',
    entityName: 'GatewayRate',
    entityId: rate._id,
    beforeState: before || null,
    afterState: rate.toObject(),
    reason: `${input.channel} cash-out rule set to ${rate.cashoutRatePercentage}% with BDT ${rate.roundingIncrement} rounding.`,
    ipAddress: meta?.ip,
    userAgent: meta?.userAgent,
  });
  return rate;
}

export async function getOperationalEndYear() {
  const config = await SystemConfig.findOne({ key: 'OPERATIONAL_END_YEAR' }).lean();
  const value = config && typeof config.value === 'number' ? config.value : DEFAULT_OPERATIONAL_END_YEAR;
  return { value, updatedAt: config?.updatedAt || null, isDefault: !config };
}

/** Public-to-members financial disclosure rules. Values are aggregates only. */
export async function getMemberTransparencySettings(): Promise<MemberTransparencySettings> {
  const config = await SystemConfig.findOne({ key: MEMBER_TRANSPARENCY_KEY }).lean();
  const stored = config?.value && typeof config.value === 'object' ? config.value as Partial<MemberTransparencySettings> : {};
  return { ...DEFAULT_MEMBER_TRANSPARENCY, ...stored };
}

export async function saveMemberTransparencySettings(
  input: MemberTransparencySettings,
  actingUser: HydratedDocument<IUser>,
  meta?: { ip?: string; userAgent?: string }
) {
  const keys = Object.keys(DEFAULT_MEMBER_TRANSPARENCY) as Array<keyof MemberTransparencySettings>;
  if (!input || keys.some((key) => typeof input[key] !== 'boolean')) {
    throw createError('Every member transparency option must be set to true or false.', 400);
  }
  const before = await SystemConfig.findOne({ key: MEMBER_TRANSPARENCY_KEY }).lean();
  const config = await SystemConfig.findOneAndUpdate(
    { key: MEMBER_TRANSPARENCY_KEY },
    { value: input, description: 'Controls organization-level financial information disclosed to member accounts.', updatedBy: actingUser._id },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  await AuditLog.create({
    performedBy: actingUser._id,
    action: 'UPDATE_MEMBER_TRANSPARENCY_SETTINGS',
    entityName: 'SystemConfig',
    entityId: config._id,
    beforeState: before || null,
    afterState: config.toObject(),
    reason: 'Updated member-facing organization transparency settings.',
    ipAddress: meta?.ip,
    userAgent: meta?.userAgent,
  });
  return getMemberTransparencySettings();
}

export async function saveOperationalEndYear(value: number, actingUser: HydratedDocument<IUser>, meta?: { ip?: string; userAgent?: string }) {
  if (!Number.isInteger(value) || value < DEFAULT_OPERATIONAL_END_YEAR || value > 2100) throw createError('Operational end year must be a whole year from 2028 through 2100.', 400);
  const before = await SystemConfig.findOne({ key: 'OPERATIONAL_END_YEAR' }).lean();
  const config = await SystemConfig.findOneAndUpdate({ key: 'OPERATIONAL_END_YEAR' }, { value, description: 'Voter-approved operational end year for final disbursement calculations.', updatedBy: actingUser._id }, { upsert: true, new: true, setDefaultsOnInsert: true });
  await AuditLog.create({ performedBy: actingUser._id, action: 'UPDATE_OPERATIONAL_END_YEAR', entityName: 'SystemConfig', entityId: config._id, beforeState: before || null, afterState: config.toObject(), reason: `Operational end year set to ${value}.`, ipAddress: meta?.ip, userAgent: meta?.userAgent });
  return config;
}

export const APP_MODULES = [
  { key: 'DASHBOARD', label: 'Dashboard & Reports', description: 'Organization dashboard, financial overview, and report summaries' },
  { key: 'DOCUMENTS', label: 'Statements & Reports', description: 'Member statements, reports, and downloadable audit documents' },
  { key: 'MEMBERS', label: 'Member Management', description: 'Register, edit, and manage member profiles & shares' },
  { key: 'SHARES', label: 'Shares & Annual Account', description: 'Share positions, transfers, and annual account reconciliation' },
  { key: 'PAYMENTS', label: 'Contributions & Payments', description: 'Record, preview, verify, and track monthly member share payments' },
  { key: 'DUES', label: 'Outstanding Dues', description: 'Active member arrears, penalty breakdowns, and member payment notices' },
  { key: 'CUSTODY', label: 'Accountant Custody Ledger', description: 'Double-entry cash, bank, and mobile gateway accounts & transfers' },
  { key: 'INVESTMENTS', label: 'Investment Management', description: 'Capital deployment, profit tracking, and project monitoring' },
  { key: 'PROJECT_WALLETS', label: 'Project Wallets & Reinvestment', description: 'Project wallet balances, reinvestment chains, and capital lineage' },
  { key: 'EXPENSES', label: 'Expense Management', description: 'Operational expenses and payment-account reporting' },
  { key: 'REPORTS', label: 'Financial Reports & Distribution', description: 'Annual closing, dividend calculations, and balance sheets' },
  { key: 'GOVERNANCE', label: 'Governance & AGM', description: 'Resolutions, meetings, voting, and regulatory minutes' },
  { key: 'SETTINGS', label: 'System Settings', description: 'Share rates, cashout percentages, and operational parameters' },
  { key: 'AUDIT', label: 'Audit & Security', description: 'Audit trails, access history, and security monitoring' },
  { key: 'MIGRATIONS', label: 'Historical Migration', description: 'Staged historical data import and reconciliation review' },
  { key: 'DISTRIBUTION', label: 'Final Distribution', description: 'Final member distribution and annual settlement workflow' },
] as const;

export const DEFAULT_DESIGNATION_PERMISSIONS: Record<string, Record<string, { canView: boolean; canEdit: boolean }>> = {
  [MemberDesignation.DIRECTOR]: {
    DASHBOARD: { canView: true, canEdit: false },
    DOCUMENTS: { canView: true, canEdit: false },
    MEMBERS: { canView: true, canEdit: false },
    SHARES: { canView: true, canEdit: false },
    PAYMENTS: { canView: true, canEdit: false },
    DUES: { canView: true, canEdit: false },
    CUSTODY: { canView: true, canEdit: false },
    INVESTMENTS: { canView: true, canEdit: true },
    PROJECT_WALLETS: { canView: true, canEdit: true },
    REPORTS: { canView: true, canEdit: true },
    GOVERNANCE: { canView: true, canEdit: true },
    DISTRIBUTION: { canView: true, canEdit: false },
    SETTINGS: { canView: true, canEdit: true },
  },
  [MemberDesignation.PRESIDENT]: {
    DASHBOARD: { canView: true, canEdit: false },
    DOCUMENTS: { canView: true, canEdit: false },
    MEMBERS: { canView: true, canEdit: true },
    SHARES: { canView: true, canEdit: true },
    PAYMENTS: { canView: true, canEdit: true },
    DUES: { canView: true, canEdit: false },
    CUSTODY: { canView: true, canEdit: true },
    INVESTMENTS: { canView: true, canEdit: true },
    PROJECT_WALLETS: { canView: true, canEdit: true },
    EXPENSES: { canView: true, canEdit: true },
    REPORTS: { canView: true, canEdit: true },
    GOVERNANCE: { canView: true, canEdit: true },
    DISTRIBUTION: { canView: true, canEdit: true },
    SETTINGS: { canView: true, canEdit: true },
  },
  [MemberDesignation.ACCOUNTANT]: {
    DASHBOARD: { canView: true, canEdit: false },
    DOCUMENTS: { canView: true, canEdit: false },
    MEMBERS: { canView: true, canEdit: false },
    SHARES: { canView: true, canEdit: false },
    PAYMENTS: { canView: true, canEdit: true },
    DUES: { canView: true, canEdit: false },
    CUSTODY: { canView: true, canEdit: true },
    EXPENSES: { canView: true, canEdit: true },
    INVESTMENTS: { canView: true, canEdit: false },
    PROJECT_WALLETS: { canView: true, canEdit: false },
    REPORTS: { canView: true, canEdit: false },
    GOVERNANCE: { canView: false, canEdit: false },
    DISTRIBUTION: { canView: true, canEdit: false },
    SETTINGS: { canView: true, canEdit: false },
  },
  [MemberDesignation.ASSISTANT_ACCOUNTANT]: {
    DASHBOARD: { canView: true, canEdit: false },
    DOCUMENTS: { canView: true, canEdit: false },
    MEMBERS: { canView: true, canEdit: false },
    SHARES: { canView: true, canEdit: false },
    PAYMENTS: { canView: true, canEdit: true },
    DUES: { canView: true, canEdit: false },
    CUSTODY: { canView: true, canEdit: true },
    EXPENSES: { canView: true, canEdit: true },
    INVESTMENTS: { canView: true, canEdit: false },
    PROJECT_WALLETS: { canView: true, canEdit: false },
    REPORTS: { canView: true, canEdit: false },
    GOVERNANCE: { canView: false, canEdit: false },
    DISTRIBUTION: { canView: true, canEdit: false },
    SETTINGS: { canView: true, canEdit: false },
  },
  [MemberDesignation.GENERAL_SECRETARY]: {
    DASHBOARD: { canView: true, canEdit: false },
    DOCUMENTS: { canView: true, canEdit: false },
    MEMBERS: { canView: true, canEdit: true },
    SHARES: { canView: true, canEdit: false },
    PAYMENTS: { canView: true, canEdit: false },
    DUES: { canView: true, canEdit: false },
    CUSTODY: { canView: true, canEdit: false },
    INVESTMENTS: { canView: true, canEdit: true },
    PROJECT_WALLETS: { canView: true, canEdit: true },
    REPORTS: { canView: true, canEdit: true },
    GOVERNANCE: { canView: true, canEdit: true },
    DISTRIBUTION: { canView: true, canEdit: false },
    SETTINGS: { canView: true, canEdit: false },
  },
  [MemberDesignation.CONVENER]: {
    DASHBOARD: { canView: true, canEdit: false },
    DOCUMENTS: { canView: true, canEdit: false },
    MEMBERS: { canView: true, canEdit: false },
    SHARES: { canView: true, canEdit: false },
    PAYMENTS: { canView: true, canEdit: false },
    DUES: { canView: true, canEdit: false },
    CUSTODY: { canView: true, canEdit: false },
    INVESTMENTS: { canView: true, canEdit: false },
    PROJECT_WALLETS: { canView: true, canEdit: false },
    REPORTS: { canView: true, canEdit: false },
    GOVERNANCE: { canView: true, canEdit: true },
    DISTRIBUTION: { canView: true, canEdit: false },
    SETTINGS: { canView: false, canEdit: false },
  },
  [MemberDesignation.VICE_PRESIDENT]: {
    DASHBOARD: { canView: true, canEdit: false },
    DOCUMENTS: { canView: true, canEdit: false },
    MEMBERS: { canView: true, canEdit: true },
    SHARES: { canView: true, canEdit: false },
    PAYMENTS: { canView: true, canEdit: false },
    DUES: { canView: true, canEdit: false },
    CUSTODY: { canView: true, canEdit: false },
    INVESTMENTS: { canView: true, canEdit: true },
    PROJECT_WALLETS: { canView: true, canEdit: true },
    REPORTS: { canView: true, canEdit: true },
    GOVERNANCE: { canView: true, canEdit: true },
    DISTRIBUTION: { canView: true, canEdit: false },
    SETTINGS: { canView: true, canEdit: false },
  },
  [MemberDesignation.TREASURER]: {
    DASHBOARD: { canView: true, canEdit: false },
    DOCUMENTS: { canView: true, canEdit: false },
    MEMBERS: { canView: true, canEdit: false },
    SHARES: { canView: true, canEdit: false },
    PAYMENTS: { canView: true, canEdit: true },
    DUES: { canView: true, canEdit: false },
    CUSTODY: { canView: true, canEdit: true },
    EXPENSES: { canView: true, canEdit: true },
    INVESTMENTS: { canView: true, canEdit: true },
    PROJECT_WALLETS: { canView: true, canEdit: true },
    REPORTS: { canView: true, canEdit: true },
    GOVERNANCE: { canView: true, canEdit: false },
    DISTRIBUTION: { canView: true, canEdit: false },
    SETTINGS: { canView: false, canEdit: false },
  },
  [MemberDesignation.EXECUTIVE_MEMBER]: {
    DASHBOARD: { canView: true, canEdit: false },
    DOCUMENTS: { canView: true, canEdit: false },
    MEMBERS: { canView: true, canEdit: false },
    SHARES: { canView: true, canEdit: false },
    PAYMENTS: { canView: true, canEdit: false },
    DUES: { canView: true, canEdit: false },
    CUSTODY: { canView: true, canEdit: false },
    INVESTMENTS: { canView: true, canEdit: false },
    PROJECT_WALLETS: { canView: true, canEdit: false },
    REPORTS: { canView: true, canEdit: false },
    GOVERNANCE: { canView: true, canEdit: true },
    DISTRIBUTION: { canView: true, canEdit: false },
    SETTINGS: { canView: false, canEdit: false },
  },
  [MemberDesignation.GENERAL_MEMBER]: {
    DOCUMENTS: { canView: true, canEdit: false },
    MEMBERS: { canView: true, canEdit: false },
    SHARES: { canView: true, canEdit: false },
    PAYMENTS: { canView: true, canEdit: false },
    DUES: { canView: true, canEdit: false },
    CUSTODY: { canView: false, canEdit: false },
    INVESTMENTS: { canView: false, canEdit: false },
    PROJECT_WALLETS: { canView: false, canEdit: false },
    REPORTS: { canView: false, canEdit: false },
    GOVERNANCE: { canView: false, canEdit: false },
    DISTRIBUTION: { canView: true, canEdit: false },
    SETTINGS: { canView: true, canEdit: false },
  },
  [UserRole.INVESTMENT_MANAGER]: {
    DASHBOARD: { canView: true, canEdit: false },
    DOCUMENTS: { canView: true, canEdit: false },
    MEMBERS: { canView: false, canEdit: false },
    PAYMENTS: { canView: false, canEdit: false },
    DUES: { canView: false, canEdit: false },
    CUSTODY: { canView: false, canEdit: false },
    INVESTMENTS: { canView: true, canEdit: true },
    PROJECT_WALLETS: { canView: true, canEdit: true },
    REPORTS: { canView: true, canEdit: false },
    GOVERNANCE: { canView: false, canEdit: false },
    SETTINGS: { canView: false, canEdit: false },
  },
};

function getDefaultModulesForKey(key: string): Record<string, { canView: boolean; canEdit: boolean }> {
  if (key === UserRole.SUPER_ADMIN || key === UserRole.ADMIN) {
    return Object.fromEntries(APP_MODULES.map((module) => [module.key, { canView: true, canEdit: true }]));
  }
  if (DEFAULT_DESIGNATION_PERMISSIONS[key]) {
    return DEFAULT_DESIGNATION_PERMISSIONS[key];
  }
  const isAccountant = key === UserRole.ACCOUNTANT;
  const isMember = key === UserRole.MEMBER;
  return {
    DASHBOARD: { canView: !isMember, canEdit: false },
    DOCUMENTS: { canView: true, canEdit: false },
    MEMBERS: { canView: true, canEdit: false },
    SHARES: { canView: true, canEdit: false },
    PAYMENTS: { canView: true, canEdit: isAccountant },
    DUES: { canView: true, canEdit: false },
    CUSTODY: { canView: !isMember, canEdit: isAccountant },
    EXPENSES: { canView: !isMember, canEdit: isAccountant },
    INVESTMENTS: { canView: !isMember, canEdit: key === UserRole.INVESTMENT_MANAGER },
    PROJECT_WALLETS: { canView: !isMember, canEdit: key === UserRole.INVESTMENT_MANAGER },
    REPORTS: { canView: !isMember, canEdit: false },
    GOVERNANCE: { canView: !isMember && !isAccountant, canEdit: false },
    DISTRIBUTION: { canView: true, canEdit: false },
    SETTINGS: { canView: true, canEdit: false },
  };
}

/**
 * Returns list of all defined roles/designations with their active module permission settings.
 */
export async function getModulePermissions() {
  const saved = await ModulePermission.find().lean();
  const savedMap = new Map<string, (typeof saved)[number]>();
  for (const doc of saved) {
    savedMap.set(doc.roleOrDesignation, doc);
  }

  const allRolesOrDesignations = [
    UserRole.SUPER_ADMIN,
    ...Object.values(MemberDesignation),
    UserRole.ADMIN,
    UserRole.ACCOUNTANT,
    UserRole.INVESTMENT_MANAGER,
    UserRole.MEMBER,
  ];

  const getDefaultModulesFor = (key: string) => getDefaultModulesForKey(key);

  const pickValidModules = (mods?: Record<string, { canView: boolean; canEdit: boolean }> | null) => {
    if (!mods) return {};
    const out: Record<string, { canView: boolean; canEdit: boolean }> = {};
    for (const mod of APP_MODULES) {
      if (mods[mod.key]) out[mod.key] = mods[mod.key];
    }
    return out;
  };

  const roleEntries = allRolesOrDesignations.map((key) => {
    const existing = savedMap.get(key);
    const defaultModules = getDefaultModulesFor(key);

    return {
      roleOrDesignation: key,
      modules: existing ? { ...defaultModules, ...pickValidModules(existing.modules) } : defaultModules,
      updatedAt: existing?.updatedAt || null,
      isCustomized: !!existing,
      isUserOverride: false,
    };
  });

  const activeUsers = await User.find({
    status: 'ACTIVE',
    role: { $ne: UserRole.SUPER_ADMIN },
  })
    .select('_id name email role designation accountantType')
    .sort({ role: 1, name: 1 })
    .lean();

  const userEntries = activeUsers.map((u) => {
    const userKey = `USER:${String(u._id)}`;
    const existing = savedMap.get(userKey);
    const baseRoleDoc =
      (u.designation ? savedMap.get(u.designation) : undefined) || savedMap.get(u.role);
    const fallbackDefaults =
      (u.designation && DEFAULT_DESIGNATION_PERMISSIONS[u.designation]) ||
      getDefaultModulesFor(u.role);
    const baseModules = baseRoleDoc
      ? { ...fallbackDefaults, ...pickValidModules(baseRoleDoc.modules) }
      : fallbackDefaults;

    return {
      roleOrDesignation: userKey,
      displayName: u.name,
      email: u.email,
      userRole: u.role,
      userDesignation: u.designation || null,
      accountantType: u.accountantType || null,
      modules: existing ? { ...baseModules, ...pickValidModules(existing.modules) } : baseModules,
      updatedAt: existing?.updatedAt || null,
      isCustomized: !!existing,
      isUserOverride: true,
    };
  });

  return [...roleEntries, ...userEntries];
}

/**
 * Super Admin updates dynamic module permissions for a given role or designation.
 */
export async function saveModulePermissions(
  roleOrDesignation: string,
  modules: Record<string, { canView: boolean; canEdit: boolean }>,
  actingUser: HydratedDocument<IUser>,
  meta?: { ip?: string; userAgent?: string }
) {
  const allowedKeys = new Set([...Object.values(MemberDesignation), ...Object.values(UserRole)]);
  const isUserKey = typeof roleOrDesignation === 'string' && /^USER:[0-9a-fA-F]{24}$/.test(roleOrDesignation);
  if (!roleOrDesignation || typeof roleOrDesignation !== 'string' || (!allowedKeys.has(roleOrDesignation as UserRole | MemberDesignation) && !isUserKey)) {
    throw createError('Valid role, designation, or user key is required.', 400);
  }
  if (isUserKey) {
    const targetUserId = roleOrDesignation.slice(5);
    const targetUser = await User.findById(targetUserId).select('role').lean();
    if (!targetUser) throw createError('Target user not found for user-wise RBAC.', 404);
    if (targetUser.role === UserRole.SUPER_ADMIN) {
      throw createError('Super Admin permissions are always unrestricted and cannot be changed.', 400);
    }
  }
  if (roleOrDesignation === UserRole.SUPER_ADMIN) {
    throw createError('Super Admin permissions are always unrestricted and cannot be changed.', 400);
  }
  if (!modules || typeof modules !== 'object' || Array.isArray(modules)) {
    throw createError('A valid module permission matrix is required.', 400);
  }
  const allowedModuleKeys = new Set<string>(APP_MODULES.map((module) => module.key));
  const normalizedModules: Record<string, { canView: boolean; canEdit: boolean }> = {};
  for (const [moduleKey, permission] of Object.entries(modules)) {
    if (!allowedModuleKeys.has(moduleKey)) continue;
    if (!permission || typeof permission.canView !== 'boolean' || typeof permission.canEdit !== 'boolean') {
      throw createError(`Module '${moduleKey}' must define boolean canView and canEdit values.`, 400);
    }
    normalizedModules[moduleKey] = {
      canView: permission.canView || permission.canEdit,
      canEdit: permission.canEdit,
    };
  }

  const before = await ModulePermission.findOne({ roleOrDesignation }).lean();
  const record = await ModulePermission.findOneAndUpdate(
    { roleOrDesignation },
    {
      roleOrDesignation,
      modules: normalizedModules,
      updatedBy: actingUser._id,
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  await AuditLog.create({
    performedBy: actingUser._id,
    action: 'UPDATE_MODULE_PERMISSIONS',
    entityName: 'ModulePermission',
    entityId: record._id,
    beforeState: before || null,
    afterState: record.toObject(),
    reason: `Updated dynamic module permissions for '${roleOrDesignation}'.`,
    ipAddress: meta?.ip,
    userAgent: meta?.userAgent,
  });

  return record;
}

/**
 * Resolves the effective module permissions for a logged in user.
 * Super Admin gets universal access.
 */
export async function getUserEffectivePermissions(user: HydratedDocument<IUser>) {
  const migrationConfig = await SystemConfig.findOne({ key: 'HISTORICAL_MIGRATION_ENABLED' }).lean();
  const isMigrationEnabled = migrationConfig ? Boolean(migrationConfig.value) : true;

  if (user.role === UserRole.SUPER_ADMIN) {
    const fullAccess: Record<string, { canView: boolean; canEdit: boolean }> = {};
    for (const mod of APP_MODULES) {
      fullAccess[mod.key] = { canView: true, canEdit: true };
    }
    if (!isMigrationEnabled) {
      fullAccess['MIGRATIONS'] = { canView: false, canEdit: false };
    }
    return {
      roleOrDesignation: 'SUPER_ADMIN',
      modules: fullAccess,
      isSuperAdmin: true,
    };
  }

  const designation = user.designation;
  const role = user.role;
  const userKey = `USER:${String(user._id)}`;
  const effectiveDesignation =
    designation && designation !== MemberDesignation.GENERAL_MEMBER ? designation : undefined;

  const userPermDoc = await ModulePermission.findOne({ roleOrDesignation: userKey }).lean();
  const permDoc =
    userPermDoc ||
    (effectiveDesignation ? await ModulePermission.findOne({ roleOrDesignation: effectiveDesignation }).lean() : null) ||
    (await ModulePermission.findOne({ roleOrDesignation: role }).lean());

  const defaultMods =
    (effectiveDesignation && DEFAULT_DESIGNATION_PERMISSIONS[effectiveDesignation]) ||
    getDefaultModulesForKey(role);

  const resolvedModules: Record<string, { canView: boolean; canEdit: boolean }> = {};
  for (const mod of APP_MODULES) {
    const defaultVal = defaultMods[mod.key] || { canView: false, canEdit: false };
    const savedVal = permDoc?.modules?.[mod.key];
    resolvedModules[mod.key] = {
      canView: typeof savedVal?.canView === 'boolean' ? savedVal.canView : defaultVal.canView,
      canEdit: typeof savedVal?.canEdit === 'boolean' ? savedVal.canEdit : defaultVal.canEdit,
    };
  }

  if (!isMigrationEnabled) {
    resolvedModules['MIGRATIONS'] = { canView: false, canEdit: false };
  }

  // Safety hard lock: If designation is DIRECTOR, enforce read-only on PAYMENTS, MEMBERS, CUSTODY
  // unless explicitly customized by Super Admin
  if (designation === MemberDesignation.DIRECTOR && !permDoc?.modules?.['PAYMENTS']) {
    resolvedModules['PAYMENTS'] = { canView: true, canEdit: false };
    resolvedModules['MEMBERS'] = { canView: true, canEdit: false };
    resolvedModules['CUSTODY'] = { canView: true, canEdit: false };
  }

  return {
    roleOrDesignation: designation || role,
    modules: resolvedModules,
    isSuperAdmin: false,
  };
}

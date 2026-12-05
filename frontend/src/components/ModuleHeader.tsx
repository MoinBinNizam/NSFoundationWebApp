import React from 'react';

export type ModuleAccentColor =
  | 'blue'
  | 'indigo'
  | 'emerald'
  | 'purple'
  | 'amber'
  | 'rose'
  | 'cyan'
  | 'teal';

const ACCENT_MAP: Record<ModuleAccentColor, { badge: string; eyebrow: string }> = {
  blue: {
    badge: 'bg-blue-500/15 text-blue-400 border-blue-500/30 shadow-blue-500/10',
    eyebrow: 'text-blue-400',
  },
  indigo: {
    badge: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30 shadow-indigo-500/10',
    eyebrow: 'text-indigo-400',
  },
  emerald: {
    badge: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30 shadow-emerald-500/10',
    eyebrow: 'text-emerald-400',
  },
  purple: {
    badge: 'bg-purple-500/15 text-purple-400 border-purple-500/30 shadow-purple-500/10',
    eyebrow: 'text-purple-400',
  },
  amber: {
    badge: 'bg-amber-500/15 text-amber-400 border-amber-500/30 shadow-amber-500/10',
    eyebrow: 'text-amber-400',
  },
  rose: {
    badge: 'bg-rose-500/15 text-rose-400 border-rose-500/30 shadow-rose-500/10',
    eyebrow: 'text-rose-400',
  },
  cyan: {
    badge: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30 shadow-cyan-500/10',
    eyebrow: 'text-cyan-400',
  },
  teal: {
    badge: 'bg-teal-500/15 text-teal-400 border-teal-500/30 shadow-teal-500/10',
    eyebrow: 'text-teal-400',
  },
};

export interface ModuleHeaderProps {
  icon: React.ReactNode;
  eyebrow: string;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  accentColor?: ModuleAccentColor;
  layout?: 'responsive' | 'stacked';
}

/**
 * Uniform module header used across all NS Foundation modules for parallel structure,
 * icon badge alignment, responsive typography, and right-aligned action controls.
 */
export const ModuleHeader: React.FC<ModuleHeaderProps> = ({
  icon,
  eyebrow,
  title,
  subtitle,
  actions,
  accentColor = 'blue',
  layout = 'responsive',
}) => {
  const accent = ACCENT_MAP[accentColor] || ACCENT_MAP.blue;

  return (
    <div
      className={
        layout === 'stacked'
          ? 'flex flex-col gap-4'
          : 'flex flex-col xl:flex-row xl:items-center justify-between gap-4'
      }
    >
      <div className="flex items-start gap-3.5 min-w-0 flex-1">
        <div
          className={`w-11 h-11 sm:w-12 sm:h-12 rounded-xl border flex items-center justify-center shrink-0 shadow-lg ${accent.badge}`}
        >
          {icon}
        </div>
        <div className="min-w-0 flex-1">
          <p className={`text-[11px] uppercase tracking-[0.2em] font-bold ${accent.eyebrow}`}>
            {eyebrow}
          </p>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white mt-1 leading-tight">
            {title}
          </h1>
          {subtitle && (
            <p className="text-xs sm:text-sm text-gray-400 mt-1 leading-relaxed max-w-3xl">
              {subtitle}
            </p>
          )}
        </div>
      </div>

      {actions && (
        <div
          className={
            layout === 'stacked'
              ? 'flex flex-wrap items-center gap-2 sm:gap-2.5'
              : 'flex flex-wrap items-center gap-2 sm:gap-2.5 xl:justify-end'
          }
        >
          {actions}
        </div>
      )}
    </div>
  );
};

import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

interface TopBarProps {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  primaryCtaLabel?: string;
  primaryCtaTo?: string;
}

export function TopBar({
  title,
  subtitle,
  action,
  primaryCtaLabel,
  primaryCtaTo,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-4 border-b border-[#303A70] bg-[#11152F]/90 px-6 py-4 backdrop-blur-md">
      <div className="min-w-0">
        <h1 className="font-display text-xl font-bold tracking-tight text-[#F0F2FF] truncate">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-0.5 text-xs text-[#AEB4D4] truncate">{subtitle}</p>
        )}
      </div>
      <div className="flex items-center gap-3 shrink-0">
        {action}
        {primaryCtaLabel && primaryCtaTo && (
          <Link
            to={primaryCtaTo}
            className="inline-flex items-center gap-2 rounded-xl bg-[#7C83E8] px-4 py-2 text-xs font-semibold text-[#11152F] transition-colors hover:bg-[#9DA5FF] whitespace-nowrap shrink-0"
          >
            {primaryCtaLabel}
          </Link>
        )}
      </div>
    </header>
  );
}

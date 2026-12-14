import type { ReactNode } from 'react';
import { FolderOpen } from 'lucide-react';

interface EmptyStateProps {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: ReactNode;
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
  icon,
}: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-[#303A70] bg-[#202654] px-6 py-12 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#303A70] bg-[#252B5A] text-[#7C83E8]">
        {icon || <FolderOpen className="h-6 w-6" />}
      </div>
      <h3 className="mt-4 font-display text-lg font-semibold text-[#F0F2FF]">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm text-[#AEB4D4]">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#7C83E8] px-4 py-2 text-sm font-semibold text-[#11152F] shadow-[0_0_20px_rgba(255,201,60,0.18)] transition-colors hover:bg-[#9DA5FF] whitespace-nowrap shrink-0"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

import { Compass, FileText, GitBranch, HelpCircle, Sparkles } from 'lucide-react';
import type { AnswerOrigin, FactOrigin, ResolutionStepLabel } from '../types';

interface FactBadgeProps {
  origin: FactOrigin | AnswerOrigin;
  resolutionStep?: ResolutionStepLabel | null;
  compact?: boolean;
}

export function FactBadge({ origin, resolutionStep, compact = false }: FactBadgeProps) {
  const sizeClass = compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2.5 py-1 text-[11px]';

  if (resolutionStep === 'NEAREST-MATCH') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-md border border-[#F59E0B]/45 bg-[#F59E0B]/15 font-mono font-semibold tracking-wide text-[#FBBF24] whitespace-nowrap shrink-0 ${sizeClass}`}
      >
        <Compass className="h-3 w-3 shrink-0" aria-hidden="true" />
        NEAREST-MATCH
      </span>
    );
  }

  if (resolutionStep === 'SYNONYM') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-md border border-[#38BDF8]/40 bg-[#38BDF8]/12 font-mono font-semibold tracking-wide text-[#38BDF8] whitespace-nowrap shrink-0 ${sizeClass}`}
      >
        <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
        SYNONYM
      </span>
    );
  }

  if (resolutionStep === 'EXACT') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-md border border-[#7C83E8]/35 bg-[#7C83E8]/12 font-mono font-semibold tracking-wide text-[#7C83E8] whitespace-nowrap shrink-0 ${sizeClass}`}
      >
        <FileText className="h-3 w-3 shrink-0" aria-hidden="true" />
        EXACT
      </span>
    );
  }

  if (
    resolutionStep === 'INFERRED (backward chaining)' ||
    resolutionStep === 'INFERRED (forward-chained)'
  ) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-md border border-[#2ECC71]/35 bg-[#2ECC71]/12 font-mono font-semibold tracking-wide text-[#34D399] whitespace-nowrap shrink-0 ${sizeClass}`}
      >
        <GitBranch className="h-3 w-3 shrink-0" aria-hidden="true" />
        {resolutionStep}
      </span>
    );
  }

  if (resolutionStep === 'NOT-FOUND' || origin === 'not_found') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-md border border-[#404040] bg-[#252B5A] font-mono font-semibold tracking-wide text-[#AEB4D4] whitespace-nowrap shrink-0 ${sizeClass}`}
      >
        <HelpCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
        {resolutionStep || 'NOT-FOUND'}
      </span>
    );
  }

  if (origin === 'extracted') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-md border border-[#7C83E8]/35 bg-[#7C83E8]/12 font-mono font-semibold tracking-wide text-[#7C83E8] whitespace-nowrap shrink-0 ${sizeClass}`}
      >
        <FileText className="h-3 w-3 shrink-0" aria-hidden="true" />
        EXTRACTED
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border border-[#2ECC71]/35 bg-[#2ECC71]/12 font-mono font-semibold tracking-wide text-[#34D399] whitespace-nowrap shrink-0 ${sizeClass}`}
    >
      <GitBranch className="h-3 w-3 shrink-0" aria-hidden="true" />
      INFERRED
    </span>
  );
}

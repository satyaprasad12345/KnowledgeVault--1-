import type { ProductionRule, TriplePattern } from '../types';

function formatPattern(p: TriplePattern): string {
  return `(${p.subject}, ${p.predicate}, ${p.object})`;
}

export function RuleCard({ rule }: { rule: ProductionRule }) {
  return (
    <article className="rounded-xl border border-[#303A70] bg-[#202654] p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-mono text-sm font-semibold text-[#7C83E8]">
          {rule.name}
        </h3>
        <span className="font-mono text-xs text-[#AEB4D4] tabular-nums">
          Priority {rule.priority}
        </span>
      </div>

      <p className="mt-2 text-sm text-[#F0F2FF]/90">{rule.description}</p>

      <div className="mt-4 space-y-2 rounded-lg bg-[#141934] p-3.5 font-mono text-xs">
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="font-semibold text-[#AEB4D4]">IF</span>
          <span className="text-[#F0F2FF]">
            {rule.condition_pattern.map(formatPattern).join('  AND  ')}
          </span>
        </div>
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="font-semibold text-[#34D399]">THEN</span>
          <span className="text-[#34D399]">
            {formatPattern(rule.conclusion_pattern)}
          </span>
        </div>
      </div>
    </article>
  );
}

import type { ReactNode } from 'react';
import { motion } from 'motion/react';

interface StatTileProps {
  label: string;
  value: number | string;
  detail?: string;
  accent?: 'yellow' | 'green' | 'neutral';
  icon?: ReactNode;
  index?: number;
}

export function StatTile({
  label,
  value,
  detail,
  accent = 'neutral',
  icon,
  index = 0,
}: StatTileProps) {
  const valueColor =
    accent === 'yellow'
      ? 'text-[#7C83E8]'
      : accent === 'green'
        ? 'text-[#34D399]'
        : 'text-[#F0F2FF]';

  const iconBg =
    accent === 'yellow'
      ? 'border-[#7C83E8]/25 bg-[#7C83E8]/10 text-[#7C83E8]'
      : accent === 'green'
        ? 'border-[#2ECC71]/25 bg-[#2ECC71]/10 text-[#34D399]'
        : 'border-[#2E2E36] bg-[#252B5A] text-[#AEB4D4]';

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, delay: index * 0.05 }}
      className="rounded-2xl border border-[#303A70] bg-[#1B2045] p-5 transition-colors hover:border-[#46518A]"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium text-[#AEB4D4]">{label}</span>
        {icon && (
          <span className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border ${iconBg}`}>
            {icon}
          </span>
        )}
      </div>
      <div className={`mt-3 font-display text-3xl font-bold tabular-nums tracking-tight ${valueColor}`}>
        {value}
      </div>
      {detail && <p className="mt-1.5 text-xs text-[#AEB4D4] tabular-nums">{detail}</p>}
    </motion.div>
  );
}

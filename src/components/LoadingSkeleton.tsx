export function LoadingSkeleton({
  rows = 4,
  variant = 'cards',
}: {
  rows?: number;
  variant?: 'cards' | 'table' | 'stats';
}) {
  if (variant === 'stats') {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="h-28 animate-pulse rounded-xl border border-[#303A70] bg-[#202654] p-5"
          >
            <div className="h-3.5 w-24 rounded bg-[#262626]" />
            <div className="mt-4 h-8 w-16 rounded bg-[#2C2C2C]" />
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'table') {
    return (
      <div className="overflow-hidden rounded-xl border border-[#303A70] bg-[#202654]">
        {Array.from({ length: rows }).map((_, i) => (
          <div
            key={i}
            className="flex animate-pulse items-center gap-4 border-b border-[#242424] px-5 py-4 last:border-b-0"
          >
            <div className="h-4 w-32 rounded bg-[#262626]" />
            <div className="h-4 w-24 rounded bg-[#303A70]" />
            <div className="h-4 flex-1 rounded bg-[#242424]" />
            <div className="h-5 w-20 rounded bg-[#262626]" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-44 animate-pulse rounded-xl border border-[#303A70] bg-[#202654] p-5"
        >
          <div className="h-5 w-40 rounded bg-[#262626]" />
          <div className="mt-3 h-3.5 w-28 rounded bg-[#252B5A]" />
          <div className="mt-6 h-10 w-full rounded bg-[#242424]" />
        </div>
      ))}
    </div>
  );
}

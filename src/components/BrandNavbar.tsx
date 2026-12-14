import { Link, useLocation } from 'react-router-dom';

const NAV_ITEMS = [
  { to: '/upload', label: 'Upload' },
  { to: '/documents', label: 'Documents' },
  { to: '/qa', label: 'Ask InfoAI' },
  { to: '/kb', label: 'Knowledge Base' },
];

interface BrandNavbarProps {
  maxWidthClass?: string;
}

export function BrandNavbar({ maxWidthClass = 'max-w-[1440px]' }: BrandNavbarProps) {
  const { pathname } = useLocation();

  return (
    <header
      className={`mx-auto mb-7 flex w-full ${maxWidthClass} flex-wrap items-center justify-between gap-4 border-b border-[#303A70] pb-4`}
    >
      <Link to="/upload" className="inline-flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#AAB1FF]">
        <img src="/assets/infoai-logo.svg" alt="" className="h-10 w-10" />
        <span className="font-display text-xl font-extrabold tracking-tight text-[#F0F2FF]">
          Info<span className="text-[#9DA5FF]">AI</span>
        </span>
      </Link>

      <nav className="flex flex-wrap items-center gap-1" aria-label="Main navigation">
        {NAV_ITEMS.map((item) => {
          const active = pathname === item.to;
          return (
            <Link
              key={item.to}
              to={item.to}
              aria-current={active ? 'page' : undefined}
              className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#AAB1FF] ${
                active
                  ? 'bg-[#252B5A] text-[#F0F2FF]'
                  : 'text-[#AEB4D4] hover:bg-[#1B2045] hover:text-[#F0F2FF]'
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}

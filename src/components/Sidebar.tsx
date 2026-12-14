import { useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  Database,
  Files,
  GitBranch,
  Menu,
  MessageSquare,
  UploadCloud,
  X,
} from 'lucide-react';

const NAV_ITEMS = [
  { to: '/upload', label: 'Upload Document', icon: UploadCloud },
  { to: '/documents', label: 'Documents', icon: Files },
  { to: '/qa', label: 'Ask InfoAI', icon: MessageSquare },
  { to: '/kb', label: 'Knowledge Base', icon: Database },
  { to: '/inference', label: 'Reasoning Lab', icon: GitBranch },
];

export function Sidebar() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

  if (location.pathname === '/upload' || location.pathname === '/qa') {
    return null;
  }

  const renderNav = (idPrefix: string) => (
    <nav className="flex flex-1 flex-col gap-1 px-3 py-4 overflow-y-auto" aria-label="Main navigation">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const isActive = item.end
          ? location.pathname === item.to
          : location.pathname === item.to ||
            location.pathname.startsWith(`${item.to}/`) ||
            (item.to === '/inference' && location.pathname === '/reasoning') ||
            (item.to === '/documents' && location.pathname.startsWith('/viewer'));

        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={() => setMobileOpen(false)}
            className={`relative flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
              isActive
                ? 'text-[#11152F] font-semibold'
                : 'text-[#AEB4D4] hover:bg-[#1B2045] hover:text-[#F0F2FF]'
            }`}
          >
            {isActive && (
              <motion.span
                layoutId={`${idPrefix}-active-pill`}
                transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                className="absolute inset-0 rounded-xl bg-[#7C83E8]"
                aria-hidden="true"
              />
            )}
            <Icon className="relative z-10 h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="relative z-10 truncate">{item.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );

  return (
    <>
      {/* Mobile Header Toggle */}
      <div className="sticky top-0 z-30 flex items-center justify-between border-b border-[#303A70] bg-[#11152F]/95 px-4 py-3 backdrop-blur lg:hidden">
        <NavLink
          to="/"
          className="font-display text-base font-extrabold tracking-tight text-[#F0F2FF] whitespace-nowrap shrink-0"
        >
          Info<span className="text-[#7C83E8]">AI</span>
        </NavLink>
        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#303A70] bg-[#1B2045] text-[#F0F2FF]"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/75"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-50 flex w-64 flex-col border-r border-[#303A70] bg-[#11152F]">
            <div className="flex items-center justify-between border-b border-[#303A70] px-5 py-4">
              <div>
                <div className="font-display text-lg font-extrabold tracking-tight text-[#F0F2FF]">
                  Info<span className="text-[#7C83E8]">AI</span>
                </div>
                <div className="text-[11px] text-[#AEB4D4]">
                  Turn Documents Into Discoverable Intelligence.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close menu"
                className="rounded-lg p-1.5 text-[#AEB4D4] hover:bg-[#1B2045] hover:text-[#F0F2FF]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {renderNav('mobile')}
          </aside>
        </div>
      )}

      {/* Desktop Fixed Left Sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-20 lg:flex lg:w-64 lg:flex-col lg:border-r lg:border-[#303A70] lg:bg-[#11152F]">
        <div className="border-b border-[#303A70] px-5 py-4">
          <NavLink
            to="/"
            className="block font-display text-lg font-extrabold tracking-tight text-[#F0F2FF] whitespace-nowrap"
          >
            Info<span className="text-[#7C83E8]">AI</span>
          </NavLink>
          <p className="mt-1 text-[11px] leading-snug text-[#AEB4D4]">
            Turn Documents Into Discoverable Intelligence.
          </p>
        </div>
        {renderNav('desktop')}
        <div className="border-t border-[#303A70] px-5 py-3.5 text-[11px] text-[#AEB4D4]">
          Deterministic Symbolic Engine
        </div>
      </aside>
    </>
  );
}

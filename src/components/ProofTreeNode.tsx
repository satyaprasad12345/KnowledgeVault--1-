import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown, ChevronRight, FileText, GitBranch, XCircle } from 'lucide-react';
import type { ProofTraceNode } from '../types';
import { FactBadge } from './FactBadge';

interface ProofTreeNodeProps {
  node: ProofTraceNode;
  activeStep: number;
  depth?: number;
  expandSignal?: { version: number; expanded: boolean };
}

export function ProofTreeNode({
  node,
  activeStep,
  depth = 0,
  expandSignal,
}: ProofTreeNodeProps) {
  const [expanded, setExpanded] = useState(true);
  const hasChildren = node.children.length > 0;

  useEffect(() => {
    if (expandSignal && expandSignal.version > 0) {
      setExpanded(expandSignal.expanded);
    }
  }, [expandSignal]);

  const isCurrent = node.step_number === activeStep;
  const isReached = node.step_number <= activeStep;

  const borderClass = isCurrent
    ? 'border-[#7C83E8] bg-[#1E1E24] shadow-[0_0_20px_rgba(255,201,60,0.12)]'
    : isReached
      ? 'border-[#303A70] bg-[#1B2045]'
      : 'border-[#22222A] bg-[#121215] opacity-45';

  return (
    <div className={depth > 0 ? 'ml-5 border-l border-[#2C2C35] pl-4' : ''}>
      <motion.div
        layout="position"
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: isReached ? 1 : 0.48, y: 0 }}
        transition={{ duration: 0.2 }}
        className={`rounded-xl border p-4 transition-colors ${borderClass}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {hasChildren && (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                aria-expanded={expanded}
                aria-label={expanded ? 'Minimize branch' : 'Maximize branch'}
                title={expanded ? 'Minimize sub-goals' : 'Maximize sub-goals'}
                className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-[#303038] bg-[#252B5A] text-[#E4E4E7] transition-colors hover:border-[#7C83E8]/60 hover:text-[#7C83E8]"
              >
                {expanded ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </button>
            )}
            <span className="font-mono text-xs text-[#AEB4D4] tabular-nums">
              Step {node.step_number}
            </span>
            {node.status === 'base_fact' ? (
              <FactBadge origin="extracted" compact />
            ) : node.status === 'inferred_by_rule' ? (
              <FactBadge origin="inferred" compact />
            ) : (
              <span className="inline-flex items-center gap-1 text-xs text-red-400">
                <XCircle className="h-3.5 w-3.5" />
                Unproved
              </span>
            )}
            {hasChildren && !expanded && (
              <span className="font-mono text-[11px] text-[#7C83E8]">
                ({node.children.length} minimized)
              </span>
            )}
          </div>

          {node.rule_name && (
            <span className="font-mono text-xs text-[#34D399]">
              rule: {node.rule_name}
            </span>
          )}
        </div>

        <div className="mt-2.5 flex items-start gap-2">
          {node.status === 'base_fact' ? (
            <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[#7C83E8]" />
          ) : (
            <GitBranch className="mt-0.5 h-4 w-4 shrink-0 text-[#34D399]" />
          )}
          <div className="min-w-0 flex-1">
            <div className="font-mono text-sm font-medium text-[#F0F2FF] break-words">
              {node.fact_triple || node.goal}
            </div>
            {node.rule_description && (
              <p className="mt-1 text-xs text-[#AEB4D4]">{node.rule_description}</p>
            )}
            {node.source_citation && (
              <p className="mt-1 text-xs text-[#7C83E8]/90">{node.source_citation}</p>
            )}
            {Object.keys(node.bindings).length > 0 && (
              <div className="mt-2 font-mono text-[11px] text-[#AEB4D4]">
                Bindings:{' '}
                {Object.entries(node.bindings)
                  .map(([k, v]) => `${k}=${v}`)
                  .join(', ')}
              </div>
            )}
          </div>
        </div>
      </motion.div>

      <AnimatePresence initial={false}>
        {hasChildren && expanded && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            className="mt-3 space-y-3 overflow-hidden"
          >
            {node.children.map((child, idx) => (
              <ProofTreeNode
                key={`${child.step_number}-${idx}`}
                node={child}
                activeStep={activeStep}
                depth={depth + 1}
                expandSignal={expandSignal}
              />
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

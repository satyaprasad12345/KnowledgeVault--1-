import { useState } from 'react';
import { ChevronDown, ChevronRight, FileText, GitBranch } from 'lucide-react';
import type { EvidenceItem, ProofTraceNode } from '../types';
import { FactBadge } from './FactBadge';

interface EvidencePanelProps {
  evidence: EvidenceItem[];
  proofTrace: ProofTraceNode[] | null;
  defaultOpen?: boolean;
}

function renderNumberedTrace(
  nodes: ProofTraceNode[],
  lines: { step: number; text: string; citation: string | null; ruleName: string | null }[],
) {
  for (const node of nodes) {
    if (node.children.length > 0) {
      renderNumberedTrace(node.children, lines);
    }
    if (node.status === 'base_fact') {
      lines.push({
        step: lines.length + 1,
        text: `Base Fact: ${node.fact_triple || node.goal}`,
        citation: node.source_citation,
        ruleName: null,
      });
    } else if (node.status === 'inferred_by_rule') {
      lines.push({
        step: lines.length + 1,
        text: `Applied rule "${node.rule_name}" -> ${node.fact_triple || node.goal}`,
        citation: node.rule_description,
        ruleName: node.rule_name,
      });
    }
  }
}

export function EvidencePanel({
  evidence,
  proofTrace,
  defaultOpen = false,
}: EvidencePanelProps) {
  const [open, setOpen] = useState(defaultOpen);

  if (evidence.length === 0 && (!proofTrace || proofTrace.length === 0)) {
    return null;
  }

  const traceLines: {
    step: number;
    text: string;
    citation: string | null;
    ruleName: string | null;
  }[] = [];
  if (proofTrace && proofTrace.length > 0) {
    renderNumberedTrace(proofTrace, traceLines);
  }

  return (
    <div className="mt-3 border-t border-[#303A70] pt-3">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="flex items-center gap-2 text-xs font-medium text-[#AEB4D4] transition-colors hover:text-[#F0F2FF]"
      >
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 text-[#7C83E8]" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-[#7C83E8]" />
        )}
        <span>
          {traceLines.length > 0
            ? `Reasoning Trace (${traceLines.length} steps) & Source Evidence (${evidence.length})`
            : `Source Evidence (${evidence.length})`}
        </span>
      </button>

      {open && (
        <div className="mt-3 space-y-3">
          {traceLines.length > 0 && (
            <div className="space-y-2 rounded-lg bg-[#141934] p-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#34D399]">
                <GitBranch className="h-3.5 w-3.5" />
                Numbered Reasoning Trace
              </div>
              <ol className="space-y-2 text-xs">
                {traceLines.map((line) => (
                  <li key={line.step} className="flex gap-2.5">
                    <span className="font-mono text-[#AEB4D4] tabular-nums">
                      {line.step}.
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-[#F0F2FF] break-words">
                        {line.text}
                      </div>
                      {line.citation && (
                        <div className="mt-0.5 text-[#AEB4D4]">{line.citation}</div>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {evidence.length > 0 && (
            <div className="space-y-2">
              {evidence.map((ev) => (
                <div
                  key={ev.fact_id}
                  className="rounded-lg bg-[#141934] p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-mono text-[#F0F2FF]">
                      <FileText className="h-3.5 w-3.5 text-[#7C83E8] shrink-0" />
                      <span>
                        ({ev.subject}, {ev.predicate}, {ev.object})
                      </span>
                    </div>
                    <FactBadge origin={ev.origin} compact />
                  </div>
                  <div className="mt-1.5 text-[#AEB4D4] tabular-nums">
                    {ev.document_filename}
                    {ev.page_number ? ` · Page ${ev.page_number}` : ''}
                    {ev.paragraph_index !== null ? ` · Paragraph ${ev.paragraph_index + 1}` : ''}
                  </div>
                  {ev.source_sentence && (
                    <blockquote className="mt-1.5 text-[#F0F2FF]/90 italic">
                      "{ev.source_sentence}"
                    </blockquote>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

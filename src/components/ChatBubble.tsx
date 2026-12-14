import { useState } from 'react';
import { motion } from 'motion/react';
import { Check, Compass, Copy, GitBranch } from 'lucide-react';
import type { AskQuestionResponse } from '../types';
import { FactBadge } from './FactBadge';
import { EvidencePanel } from './EvidencePanel';

interface ChatBubbleProps {
  item: AskQuestionResponse;
  onInspectTrace?: (questionId: number) => void;
}

export function ChatBubble({ item, onInspectTrace }: ChatBubbleProps) {
  const [copied, setCopied] = useState(false);

  function cleanAnswerText(text: string): string {
    const collapsed = text.replace(/(.{15,}?)(?:\s*[;,]?\s*\1){1,}/gi, '$1');
    const parts = collapsed
      .split(/(?<=[.!?])\s+|(?:;\s*|\s+-\s+)/)
      .map((part) => part.trim())
      .filter(Boolean);
    const seen = new Set<string>();
    return parts
      .filter((part) => {
        const key = part.toLowerCase().replace(/\s+/g, ' ');
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .join(' ');
  }

  const answerText = cleanAnswerText(item.answer_text);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(answerText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted environments
    }
  }

  const isNearestMatch = item.resolution_step === 'NEAREST-MATCH';
  const nearestLiteralSentence =
    item.nearest_match_details?.literal_source_sentence || item.evidence[0]?.source_sentence || null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="space-y-3"
    >
      {/* User Question */}
      <div className="flex justify-end">
        <div className="max-w-2xl rounded-2xl border border-[#303A70] bg-[#252B5A] px-4 py-3 text-sm text-[#F0F2FF]">
          {item.question_text}
        </div>
      </div>

      {/* System Answer */}
      <div className="flex justify-start">
        <div className="w-full max-w-3xl rounded-2xl border border-[#303A70] bg-[#1B2045] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 text-xs text-[#AEB4D4]">
              <FactBadge
                origin={item.answer_origin}
                resolutionStep={item.resolution_step}
              />
              <span className="font-mono text-[#F0F2FF]">{item.classified_type}</span>
              {item.matched_entities.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Entities: {item.matched_entities.join(', ')}</span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                aria-label="Copy answer"
                className="inline-flex items-center gap-1 rounded-lg border border-[#303A70] bg-[#252B5A] px-2.5 py-1.5 text-xs font-medium text-[#CDD2F0] transition-colors hover:bg-[#343C78]"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-[#34D399]" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>

              {onInspectTrace && item.answer_origin === 'inferred' && (
                <button
                  type="button"
                  onClick={() => onInspectTrace(item.question_id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#2ECC71]/35 bg-[#2ECC71]/10 px-3 py-1.5 text-xs font-medium text-[#34D399] transition-colors hover:bg-[#2ECC71]/20 whitespace-nowrap shrink-0"
                >
                  <GitBranch className="h-3.5 w-3.5" />
                  Inspect Proof Tree
                </button>
              )}
            </div>
          </div>

          <p className="mt-3 whitespace-pre-line text-xl leading-relaxed text-[#F0F2FF] sm:text-2xl">
            {answerText}
          </p>

          {isNearestMatch && (
            <div className="mt-3 rounded-xl border border-[#F59E0B]/35 bg-[#F59E0B]/10 p-3.5">
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#FBBF24]">
                <Compass className="h-3.5 w-3.5 shrink-0" />
                <span>Closest match found</span>
                {item.nearest_match_details && (
                  <span className="font-mono font-normal text-[#FDE68A]">
                    · {item.nearest_match_details.overlap_count} keyword overlap (
                    {item.nearest_match_details.matched_tokens.join(', ')})
                  </span>
                )}
              </div>
              {nearestLiteralSentence && (
                <blockquote className="mt-2 border-l-2 border-[#F59E0B]/60 pl-3 text-xs italic text-[#F0F2FF]">
                  &ldquo;{nearestLiteralSentence}&rdquo;
                </blockquote>
              )}
            </div>
          )}

          <EvidencePanel
            evidence={item.evidence}
            proofTrace={item.proof_trace}
            defaultOpen={item.answer_origin === 'inferred' || isNearestMatch}
          />
        </div>
      </div>
    </motion.div>
  );
}

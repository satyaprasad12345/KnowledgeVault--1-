import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { kbApi } from '../api/client';
import type { ProductionRule } from '../types';
import { TopBar } from '../components/TopBar';
import { RuleCard } from '../components/RuleCard';

export default function Methodology() {
  const [rules, setRules] = useState<ProductionRule[]>([]);

  useEffect(() => {
    kbApi.listRules().then(setRules).catch(() => {});
  }, []);

  return (
    <div className="min-h-screen">
      <TopBar
        title="Symbolic AI Methodology"
        subtitle="Classical AI architecture, formal constraints, and deterministic inference documentation"
        primaryCtaLabel="Explore Knowledge Base"
        primaryCtaTo="/kb"
      />

      <main className="mx-auto max-w-4xl space-y-8 p-6">
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-2xl border border-[#303A70] bg-[#1B2045] p-6"
        >
          <h2 className="font-display text-lg font-bold text-[#F0F2FF]">
            1. Why Symbolic AI Instead of NLP or RAG?
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-[#AEB4D4]">
            InfoAI answers questions over uploaded documents using classical symbolic
            artificial intelligence. Large Language Models, vector embeddings, vector databases,
            and RAG pipelines are strictly excluded from the question-answering path. Every fact
            is represented explicitly as a structured triple, every deduction is governed by
            verifiable IF-THEN production rules, and every answer either cites an exact source
            sentence or presents a complete deductive proof tree. When the Knowledge Base lacks
            sufficient evidence, the system explicitly reports{' '}
            <span className="font-mono text-[#F0F2FF]">NOT FOUND</span> rather than guessing.
          </p>

          {/* Animated Dual-Chaining Architecture Diagram */}
          <div className="kv-grid-bg mt-5 overflow-x-auto rounded-xl border border-[#24242B] bg-[#11152F] p-4">
            <svg viewBox="0 0 760 155" className="h-36 min-w-[600px] w-full select-none">
              {/* Forward Chaining Flow */}
              <text x="16" y="24" fill="#7C83E8" fontSize="10.5" fontFamily="JetBrains Mono, monospace">
                FORWARD CHAINING (INGESTION FIXPOINT)
              </text>
              <rect x="16" y="34" width="150" height="36" rx="8" fill="#18181D" stroke="#303A70" />
              <text x="91" y="56" textAnchor="middle" fill="#F0F2FF" fontSize="11">Base Triples</text>
              <line x1="166" y1="52" x2="246" y2="52" stroke="#7C83E8" strokeWidth="1.8" strokeDasharray="4 4" />
              <rect x="246" y="34" width="190" height="36" rx="8" fill="#18181D" stroke="#7C83E8" strokeOpacity="0.6" />
              <text x="341" y="56" textAnchor="middle" fill="#7C83E8" fontSize="11">IF-THEN Unification</text>
              <line x1="436" y1="52" x2="516" y2="52" stroke="#2ECC71" strokeWidth="1.8" strokeDasharray="4 4" />
              <rect x="516" y="34" width="224" height="36" rx="8" fill="#18181D" stroke="#2ECC71" strokeOpacity="0.65" />
              <text x="628" y="56" textAnchor="middle" fill="#34D399" fontSize="11">Materialized Inferred Facts</text>

              {/* Backward Chaining Flow */}
              <text x="16" y="98" fill="#34D399" fontSize="10.5" fontFamily="JetBrains Mono, monospace">
                BACKWARD CHAINING (GOAL-DIRECTED PROOF)
              </text>
              <rect x="16" y="108" width="150" height="36" rx="8" fill="#18181D" stroke="#303A70" />
              <text x="91" y="130" textAnchor="middle" fill="#F0F2FF" fontSize="11">Query Goal (?x, p, ?z)</text>
              <line x1="166" y1="126" x2="246" y2="126" stroke="#34D399" strokeWidth="1.8" strokeDasharray="4 4" />
              <rect x="246" y="108" width="190" height="36" rx="8" fill="#18181D" stroke="#34D399" strokeOpacity="0.6" />
              <text x="341" y="130" textAnchor="middle" fill="#34D399" fontSize="11">Recursive Sub-Goal Match</text>
              <line x1="436" y1="126" x2="516" y2="126" stroke="#7C83E8" strokeWidth="1.8" strokeDasharray="4 4" />
              <rect x="516" y="108" width="224" height="36" rx="8" fill="#18181D" stroke="#7C83E8" strokeOpacity="0.65" />
              <text x="628" y="130" textAnchor="middle" fill="#7C83E8" fontSize="11">Step-by-Step Proof Tree</text>
            </svg>
          </div>
        </motion.section>

        <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-[#303A70] bg-[#1B2045] p-5">
            <h3 className="font-display text-sm font-semibold text-[#7C83E8]">
              Knowledge Representation
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-[#AEB4D4]">
              Facts are stored as <code className="text-[#F0F2FF]">(subject, predicate, object)</code>{' '}
              triples forming a directed knowledge graph in SQLite. Each entity also compiles an
              Entity Frame mapping attribute slots to observed values, while every fact preserves{' '}
              <code className="text-[#F0F2FF]">origin</code> (<code className="text-[#7C83E8]">extracted</code> vs{' '}
              <code className="text-[#34D399]">inferred</code>).
            </p>
          </div>

          <div className="rounded-2xl border border-[#303A70] bg-[#1B2045] p-5">
            <h3 className="font-display text-sm font-semibold text-[#7C83E8]">
              Rule-Based Extraction &amp; Inverted Index
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-[#AEB4D4]">
              Documents are decoded into page- and paragraph-indexed sentences via abbreviation-guarded
              regex boundaries. Hand-written extraction templates produce triples and populate a
              stopword-filtered inverted <code className="text-[#F0F2FF]">keyword_index</code> for fast
              symbolic lookup.
            </p>
          </div>

          <div className="rounded-2xl border border-[#303A70] bg-[#1B2045] p-5">
            <h3 className="font-display text-sm font-semibold text-[#34D399]">
              Forward Chaining (Ingestion Time)
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-[#AEB4D4]">
              Upon upload, the forward-chaining engine scans all production rules against working
              memory, unifies variables (<code className="text-[#F0F2FF]">?x, ?y, ?z</code>), asserts
              derived facts with rule provenance, and iterates until reaching a deterministic fixpoint.
            </p>
          </div>

          <div className="rounded-2xl border border-[#303A70] bg-[#1B2045] p-5">
            <h3 className="font-display text-sm font-semibold text-[#34D399]">
              Backward Chaining (Live Q&amp;A)
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-[#AEB4D4]">
              When no directly extracted fact satisfies a question, the query builder supplies a goal
              pattern to the backward chainer, which recursively unifies rule conclusions and proves
              sub-goals down to extracted base facts, emitting a step-by-step proof tree.
            </p>
          </div>
        </section>

        <section className="space-y-4">
          <h2 className="font-display text-lg font-bold text-[#F0F2FF]">
            2. Active Production Rules ({rules.length})
          </h2>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {rules.map((r) => (
              <RuleCard key={r.id} rule={r} />
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}

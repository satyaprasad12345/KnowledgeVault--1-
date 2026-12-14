import { motion } from 'motion/react';

interface SymbolicPipelineGraphicProps {
  documentsCount: number;
  factsCount: number;
  rulesCount: number;
  inferredCount: number;
}

const STAGES = [
  { id: 'docs', x: 84, title: 'Documents', sub: 'PDF · DOCX · TXT', color: '#E4E4E7' },
  { id: 'extract', x: 274, title: 'Regex Extractor', sub: 'Triple & Frame Parser', color: '#7C83E8' },
  { id: 'kb', x: 468, title: 'Triple Store', sub: 'Graph + Inverted Index', color: '#60A5FA' },
  { id: 'engine', x: 662, title: 'Rule Engine', sub: 'Forward & Backward', color: '#2ECC71' },
  { id: 'proof', x: 856, title: 'Verified Answer', sub: 'Cited Proof Tree', color: '#7C83E8' },
];

export function SymbolicPipelineGraphic({
  documentsCount,
  factsCount,
  rulesCount,
  inferredCount,
}: SymbolicPipelineGraphicProps) {
  const metricBadges = [
    `${documentsCount} docs`,
    'deterministic',
    `${factsCount} triples`,
    `${rulesCount} rules`,
    `${inferredCount} inferred`,
  ];

  return (
    <div className="kv-grid-bg relative overflow-hidden rounded-2xl border border-[#2A2A30] bg-[#131317] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="font-mono text-[11px] uppercase tracking-wider text-[#7C83E8]">
            Symbolic Architecture
          </span>
          <h2 className="mt-1 font-display text-base font-semibold text-[#F0F2FF]">
            Deterministic Knowledge Compilation &amp; Deductive Proof Pipeline
          </h2>
        </div>
        <div className="font-mono text-xs text-[#AEB4D4] tabular-nums">
          Zero LLMs · Zero Embeddings · 100% Traceable
        </div>
      </div>

      <div className="mt-4 overflow-x-auto">
        <svg
          viewBox="0 0 944 144"
          className="h-36 min-w-[740px] w-full select-none"
          aria-label="Deterministic symbolic knowledge compilation pipeline diagram"
        >
          <defs>
            <linearGradient id="kv-pipe-grad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#AEB4D4" stopOpacity="0.4" />
              <stop offset="35%" stopColor="#7C83E8" stopOpacity="0.85" />
              <stop offset="70%" stopColor="#60A5FA" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#2ECC71" stopOpacity="0.9" />
            </linearGradient>
          </defs>

          {/* Base Connector Track */}
          <line
            x1="120"
            y1="68"
            x2="830"
            y2="68"
            stroke="#27272E"
            strokeWidth="2.5"
            strokeLinecap="round"
          />

          {/* Animated Signal Path */}
          <motion.line
            x1="120"
            y1="68"
            x2="830"
            y2="68"
            stroke="url(#kv-pipe-grad)"
            strokeWidth="2.5"
            strokeDasharray="10 14"
            strokeLinecap="round"
            initial={{ strokeDashoffset: 48 }}
            animate={{ strokeDashoffset: 0 }}
            transition={{ duration: 2.2, repeat: Infinity, ease: 'linear' }}
          />

          {/* Traveling Symbolic Pulse */}
          <motion.circle
            cy="68"
            r="4.5"
            fill="#7C83E8"
            initial={{ cx: 120, opacity: 0 }}
            animate={{ cx: [120, 468, 830], opacity: [0.2, 1, 0.2] }}
            transition={{ duration: 3.8, repeat: Infinity, ease: 'easeInOut' }}
          />

          {/* Pipeline Nodes */}
          {STAGES.map((stage, idx) => (
            <motion.g
              key={stage.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, delay: idx * 0.06 }}
            >
              <rect
                x={stage.x - 74}
                y={22}
                width={148}
                height={92}
                rx={12}
                fill="#18181D"
                stroke="#2C2C34"
                strokeWidth="1.2"
              />
              <circle
                cx={stage.x - 52}
                cy={42}
                r={5}
                fill={stage.color}
              />
              <text
                x={stage.x - 40}
                y={46}
                fill="#F0F2FF"
                fontSize="12"
                fontWeight="700"
                fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
              >
                {stage.title}
              </text>
              <text
                x={stage.x - 58}
                y={68}
                fill="#AEB4D4"
                fontSize="10.5"
                fontFamily="DM Sans, system-ui, sans-serif"
              >
                {stage.sub}
              </text>
              <text
                x={stage.x - 58}
                y={96}
                fill={stage.color}
                fontSize="10.5"
                fontWeight="600"
                fontFamily="JetBrains Mono, monospace"
              >
                {metricBadges[idx]}
              </text>
            </motion.g>
          ))}
        </svg>
      </div>
    </div>
  );
}

/**
 * The coding agents (harnesses) a chat can use, and the models each offers.
 * The first model of each harness is its default.
 */
export const HARNESSES = {
  'claude-code': {
    label: 'Claude Code',
    models: [
      { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5' },
      { id: 'claude-opus-5-5', label: 'Opus 5.5' },
      { id: 'claude-haiku-5-5', label: 'Haiku 5.5' },
    ],
  },
} as const;

export type HarnessId = keyof typeof HARNESSES;

export const HARNESS_IDS = Object.keys(HARNESSES) as [
  HarnessId,
  ...HarnessId[],
];

export const DEFAULT_HARNESS: HarnessId = 'claude-code';

export function defaultModelOf(harness: HarnessId): string {
  return HARNESSES[harness].models[0].id;
}

export function isModelOf(harness: string, model: string): boolean {
  const entry = HARNESSES[harness as HarnessId];
  return entry?.models.some((m) => m.id === model) ?? false;
}

import { DEFAULT_BOARD, SIZE_PRESETS } from './rules.js';

function normalizeSize(size = {}, preset = {}) {
  const merged = {
    widthMm: size.widthMm ?? preset.widthMm ?? null,
    heightMm: size.heightMm ?? preset.heightMm ?? null,
    diameterMm: size.diameterMm ?? preset.diameterMm ?? null,
    thicknessMm: size.thicknessMm ?? preset.thicknessMm ?? null,
    lengthMm: size.lengthMm ?? preset.lengthMm ?? null
  };

  if (!merged.widthMm && merged.diameterMm) {
    merged.widthMm = merged.diameterMm;
  }

  if (!merged.heightMm && merged.diameterMm) {
    merged.heightMm = merged.diameterMm;
  }

  return merged;
}

export function normalizeAssetSize(asset) {
  const preset = asset.sizePreset ? SIZE_PRESETS[asset.sizePreset] ?? {} : {};
  const size = normalizeSize(asset.size, preset);

  return {
    priority: 'secondary',
    description: '',
    metadata: {},
    ...asset,
    shape: asset.shape ?? preset.shape ?? 'custom',
    size
  };
}

export function createProjectDocument(input = {}) {
  const assets = (input.assets ?? []).map(normalizeAssetSize);
  const baseboard = assets.find((asset) => asset.category === 'baseboard');

  return {
    id: input.id ?? `project-${Date.now()}`,
    name: input.name ?? '未命名痛板',
    brief: {
      stylePreset: 'sweet',
      stylePrompt: '',
      budgetTier: '60-100',
      difficultyTier: 'medium',
      mode: 'quick',
      ...input.brief
    },
    boardSpec: baseboard
      ? {
          material: 'user-provided',
          shape: baseboard.shape ?? 'rect',
          widthMm: baseboard.size.widthMm,
          heightMm: baseboard.size.heightMm,
          thicknessMm: baseboard.size.thicknessMm ?? DEFAULT_BOARD.thicknessMm
        }
      : { ...DEFAULT_BOARD },
    assets
  };
}

import { BUDGET_TIERS, COST_BY_BUDGET, DEFAULT_BOARD, STYLE_PRESETS } from './rules.js';

function clamp(value, min, max) {
  return Math.max(min, Math.min(value, max));
}

function buildPalette(brief) {
  const preset = STYLE_PRESETS[brief.stylePreset] ?? STYLE_PRESETS.sweet;
  if (/蓝白|海洋|ocean/i.test(brief.stylePrompt ?? '')) {
    return { primary: '#8bb8ff', secondary: '#f4fbff', accent: '#4f7fe3' };
  }
  return { ...preset.palette };
}

function estimateProject(brief, layerCount) {
  const budget = COST_BY_BUDGET[brief.budgetTier] ?? COST_BY_BUDGET['60-100'];
  const difficultyScore =
    brief.difficultyTier === 'high' ? 4 : brief.difficultyTier === 'low' ? 2 : 3;
  const durationMinutes = budget.tutorialMinutes + layerCount * 8;

  return {
    costMin: budget.min,
    costMax: budget.max,
    difficulty: difficultyScore,
    durationMinutes
  };
}

function computeBoard(project, subjects) {
  const baseboard = project.assets.find((asset) => asset.category === 'baseboard');
  if (baseboard) {
    return {
      source: 'user',
      widthMm: baseboard.size.widthMm,
      heightMm: baseboard.size.heightMm,
      thicknessMm: baseboard.size.thicknessMm ?? DEFAULT_BOARD.thicknessMm,
      material: 'user-provided'
    };
  }

  const subjectsWidth = subjects.reduce((sum, asset) => sum + (asset.size.widthMm ?? 60), 0);
  return {
    source: 'generated',
    widthMm: clamp(subjectsWidth + 110, 180, 420),
    heightMm: project.brief.mode === 'deep' ? 260 : 220,
    thicknessMm: DEFAULT_BOARD.thicknessMm,
    material: DEFAULT_BOARD.material
  };
}

function placeSubjects(board, subjects) {
  if (!subjects.length) {
    return [];
  }

  const spacing = 18;
  const totalWidth =
    subjects.reduce((sum, asset) => sum + (asset.size.widthMm ?? 60), 0) +
    spacing * Math.max(0, subjects.length - 1);
  const startX = clamp((board.widthMm - totalWidth) / 2, 12, board.widthMm / 3);
  const centerY = board.heightMm / 2;

  return subjects.map((asset, index) => {
    const widthMm = asset.size.widthMm ?? 60;
    const heightMm = asset.size.heightMm ?? 60;
    const xMm =
      startX +
      subjects
        .slice(0, index)
        .reduce((sum, item) => sum + (item.size.widthMm ?? 60) + spacing, 0);
    const yMm = clamp(centerY - heightMm / 2 + (asset.priority === 'primary' ? -10 : 12), 10, board.heightMm - heightMm - 10);

    return {
      id: `layer-${asset.id}`,
      kind: 'subject',
      assetId: asset.id,
      materialType: asset.itemType,
      xMm,
      yMm,
      widthMm,
      heightMm,
      rotationDeg: asset.priority === 'primary' ? 0 : index % 2 === 0 ? -4 : 4,
      centerXMm: xMm + widthMm / 2,
      centerYMm: yMm + heightMm / 2,
      locked: false,
      visible: true
    };
  });
}

function buildDecorations(project, board) {
  const budget = COST_BY_BUDGET[project.brief.budgetTier] ?? COST_BY_BUDGET['60-100'];
  const ribbonAsset = project.assets.find(
    (asset) => asset.category === 'decoration' && asset.itemType === 'ribbon'
  );
  const ribbonAllowanceMm = ribbonAsset?.size.lengthMm ?? board.widthMm * 4;
  const targetRibbonCount = Math.min(project.brief.mode === 'deep' ? 3 : 2, budget.decorationCount);
  const nominalRibbonLength = Math.min(Math.floor(ribbonAllowanceMm / targetRibbonCount), board.widthMm * 0.75);

  const ribbons = Array.from({ length: targetRibbonCount }, (_, index) => {
    const widthMm = clamp(board.widthMm * 0.42, 70, board.widthMm - 30);
    const heightMm = 14;
    const xMm = index % 2 === 0 ? 18 : board.widthMm - widthMm - 18;
    const yMm = 18 + index * 30;

    return {
      id: `decor-ribbon-${index + 1}`,
      kind: 'decoration',
      assetId: ribbonAsset?.id ?? null,
      materialType: 'ribbon',
      xMm,
      yMm,
      widthMm,
      heightMm,
      lengthMm: nominalRibbonLength,
      rotationDeg: index % 2 === 0 ? -8 : 8,
      visible: true,
      locked: false
    };
  });

  const flowers = Array.from({ length: Math.max(1, budget.decorationCount - 1) }, (_, index) => ({
    id: `decor-flower-${index + 1}`,
    kind: 'decoration',
    assetId: null,
    materialType: 'flower',
    xMm: index % 2 === 0 ? 12 + index * 18 : board.widthMm - 36 - index * 14,
    yMm: index < 2 ? 12 : board.heightMm - 32,
    widthMm: 22,
    heightMm: 22,
    rotationDeg: index * 11,
    visible: true,
    locked: false
  }));

  return [...ribbons, ...flowers];
}

export function lowerBudgetTier(currentTier) {
  const currentIndex = BUDGET_TIERS.indexOf(currentTier);
  if (currentIndex <= 0) {
    return BUDGET_TIERS[0];
  }
  return BUDGET_TIERS[currentIndex - 1];
}

export function generateDesign(project) {
  const subjects = project.assets.filter((asset) => asset.category === 'subject');
  const board = computeBoard(project, subjects);
  const layers = [
    {
      id: 'baseboard-layer',
      kind: 'baseboard',
      assetId: project.assets.find((asset) => asset.category === 'baseboard')?.id ?? null,
      materialType: 'baseboard',
      xMm: 0,
      yMm: 0,
      widthMm: board.widthMm,
      heightMm: board.heightMm,
      rotationDeg: 0,
      visible: true,
      locked: true
    },
    ...buildDecorations(project, board),
    ...placeSubjects(board, subjects)
  ];

  return {
    id: `design-${project.id}`,
    board,
    brief: { ...project.brief },
    palette: buildPalette(project.brief),
    layers,
    estimates: estimateProject(project.brief, layers.length)
  };
}

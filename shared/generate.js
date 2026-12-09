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

function orderSubjectsSymmetrically(subjects) {
  const primaries = subjects.filter((asset) => asset.priority === 'primary');
  const secondaries = subjects.filter((asset) => asset.priority !== 'primary');
  if (!primaries.length || secondaries.length < 2) {
    return subjects;
  }
  const left = [];
  const right = [];
  secondaries.forEach((asset, idx) => {
    if (idx % 2 === 0) left.push(asset);
    else right.push(asset);
  });
  return [...left, ...primaries, ...right];
}

function placeSubjects(board, subjects) {
  if (!subjects.length) {
    return [];
  }

  const ordered = orderSubjectsSymmetrically(subjects);
  const marginX = 8;
  const usableW = Math.max(40, board.widthMm - marginX * 2);

  // Pack subjects into balanced rows that never overflow board.widthMm
  const rows = [];
  let currentRow = [];
  let currentRowW = 0;
  const minGap = 4;
  for (const asset of ordered) {
    const w = Math.min(asset.size.widthMm ?? 60, usableW);
    const nextW = currentRow.length ? currentRowW + minGap + w : w;
    if (currentRow.length && nextW > usableW) {
      rows.push(currentRow);
      currentRow = [asset];
      currentRowW = w;
    } else {
      currentRow.push(asset);
      currentRowW = nextW;
    }
  }
  if (currentRow.length) rows.push(currentRow);

  const rowHeights = rows.map((row) =>
    Math.max(...row.map((asset) => asset.size.heightMm ?? 60))
  );
  const rowGap = rows.length > 1 ? clamp(Math.floor((board.heightMm - rowHeights.reduce((a, b) => a + b, 0) - 24) / (rows.length - 1)), 6, 18) : 0;
  const totalBlockH = rowHeights.reduce((a, b) => a + b, 0) + rowGap * Math.max(0, rows.length - 1);
  let cursorY = clamp((board.heightMm - totalBlockH) / 2, 8, Math.max(8, board.heightMm - totalBlockH - 8));

  const layers = [];
  rows.forEach((row, rIdx) => {
    const sumW = row.reduce((sum, asset) => sum + (asset.size.widthMm ?? 60), 0);
    const gap =
      row.length > 1
        ? clamp(Math.floor((usableW - sumW) / (row.length - 1)), 2, 16)
        : 0;
    const rowTotalW = sumW + gap * Math.max(0, row.length - 1);
    let cursorX = clamp((board.widthMm - rowTotalW) / 2, marginX, Math.max(marginX, board.widthMm - rowTotalW - marginX));
    const rowH = rowHeights[rIdx];

    row.forEach((asset, index) => {
      const widthMm = asset.size.widthMm ?? 60;
      const heightMm = asset.size.heightMm ?? 60;
      const xMm = clamp(cursorX, 4, Math.max(4, board.widthMm - widthMm - 4));
      const verticalOffset = rows.length === 1 ? (asset.priority === 'primary' ? -6 : 6) : 0;
      const yMm = clamp(
        cursorY + (rowH - heightMm) / 2 + verticalOffset,
        6,
        Math.max(6, board.heightMm - heightMm - 6)
      );
      cursorX += widthMm + gap;

      layers.push({
        id: `layer-${asset.id}`,
        kind: 'subject',
        assetId: asset.id,
        materialType: asset.itemType,
        xMm: Math.round(xMm * 10) / 10,
        yMm: Math.round(yMm * 10) / 10,
        widthMm,
        heightMm,
        rotationDeg: asset.priority === 'primary' ? 0 : index % 2 === 0 ? -4 : 4,
        centerXMm: xMm + widthMm / 2,
        centerYMm: yMm + heightMm / 2,
        locked: false,
        visible: true
      });
    });

    cursorY += rowH + rowGap;
  });

  return layers;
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

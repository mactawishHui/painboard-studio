import { generateDesign, lowerBudgetTier } from './generate.js';

function cloneDesign(design) {
  return structuredClone(design);
}

function reduceDecorations(layers) {
  const ribbons = layers.filter((layer) => layer.materialType === 'ribbon').slice(0, 2);
  const others = layers.filter(
    (layer) => layer.materialType !== 'ribbon' && layer.kind !== 'decoration'
  );
  const lightDecor = layers
    .filter((layer) => layer.materialType === 'flower')
    .slice(0, 1);

  return [...layers.filter((layer) => layer.kind === 'baseboard'), ...ribbons, ...lightDecor, ...others];
}

export function applyTextRevision(project, design, instruction = '') {
  const revised = cloneDesign(design);
  const normalized = instruction.trim();

  if (/主吧唧.*居中|居中.*主吧唧|center/i.test(normalized)) {
    const primary = revised.layers.find((layer) => layer.assetId === 'sub-main') ??
      revised.layers.find((layer) => layer.kind === 'subject');

    if (primary) {
      primary.xMm = revised.board.widthMm / 2 - primary.widthMm / 2;
      primary.centerXMm = revised.board.widthMm / 2;
    }
  }

  if (/蓝白|ocean|海洋/.test(normalized)) {
    revised.palette = { primary: '#8bb8ff', secondary: '#f4fbff', accent: '#4f7fe3' };
  }

  if (/降低预算|更省|便宜/.test(normalized)) {
    revised.brief.budgetTier = lowerBudgetTier(revised.brief.budgetTier);
  }

  if (/减少装饰|降低复杂度|简化/.test(normalized)) {
    revised.layers = reduceDecorations(revised.layers);
  }

  if (/重新生成|重排/.test(normalized)) {
    return generateDesign({
      ...project,
      brief: revised.brief
    });
  }

  return revised;
}

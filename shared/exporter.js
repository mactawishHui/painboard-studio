import { TOOL_CATALOG } from './rules.js';

function formatSizeLabel(asset) {
  const { widthMm, heightMm, diameterMm, thicknessMm, lengthMm } = asset.size ?? {};
  if (lengthMm) {
    return `${lengthMm} mm`;
  }
  if (diameterMm) {
    return `${diameterMm} mm`;
  }

  const base = [widthMm, heightMm].filter(Boolean).join(' x ');
  if (!base) {
    return '自定义尺寸';
  }

  return thicknessMm ? `${base} mm, ${thicknessMm} mm` : `${base} mm`;
}

function buildTutorial(project, design) {
  return {
    coverTitle: `${project.name} 制作教学`,
    steps: [
      {
        title: '确认底板尺寸与主体定位',
        description: `按 ${design.board.widthMm} x ${design.board.heightMm} mm 的成品尺寸准备底板，并标记主体中心线。`
      },
      {
        title: '铺设底层装饰',
        description: '优先固定丝带与蕾丝走向，再预留主体安装位置。'
      },
      {
        title: '安装主体与花托',
        description: '按主次关系安装主体素材，确保受力均匀且不遮挡关键图案。'
      },
      {
        title: '补充角花、珍珠与收尾',
        description: '在四角与视觉空白区补充装饰，最后检查整体对称与粘接稳定性。'
      }
    ]
  };
}

export function buildExportBundle(project, design) {
  const items = project.assets.map((asset) => ({
    id: asset.id,
    name: asset.name,
    category: asset.category,
    itemType: asset.itemType,
    sizeLabel: formatSizeLabel(asset),
    sourceType: asset.category === 'baseboard' || asset.category === 'decoration' ? 'user-or-platform' : 'user'
  }));

  return {
    summary: {
      boardSizeLabel: `${design.board.widthMm} x ${design.board.heightMm} mm`,
      costLabel: `${design.estimates.costMin}-${design.estimates.costMax}`,
      durationLabel: `${design.estimates.durationMinutes} min`,
      difficultyLabel: `${design.estimates.difficulty}/5`
    },
    finalImage: {
      board: design.board,
      layers: design.layers.map((layer) => ({ ...layer }))
    },
    explodedView: {
      board: design.board,
      layers: design.layers.map((layer, index) => ({
        ...layer,
        order: index + 1,
        explodedOffsetMm: index * 8
      }))
    },
    inventories: {
      materials: items.filter((item) => item.category !== 'subject'),
      tools: TOOL_CATALOG.map((name) => ({ name })),
      items
    },
    tutorial: buildTutorial(project, design)
  };
}

function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function colorForLayer(layer, palette) {
  switch (layer.kind) {
    case 'baseboard':
      return palette.secondary;
    case 'subject':
      return palette.accent;
    default:
      return palette.primary;
  }
}

export function renderDesignSvg(design, { exploded = false } = {}) {
  const scale = 4;
  const width = design.board.widthMm * scale;
  const height = (design.board.heightMm + (exploded ? design.layers.length * 10 : 0)) * scale;

  const shapes = design.layers.map((layer, index) => {
    const x = layer.xMm * scale;
    const y = (layer.yMm + (exploded ? index * 10 : 0)) * scale;
    const layerWidth = layer.widthMm * scale;
    const layerHeight = layer.heightMm * scale;
    const fill = colorForLayer(layer, design.palette);
    const label = `${layer.kind}:${layer.materialType}`;

    if (layer.kind === 'subject' && layer.widthMm === layer.heightMm) {
      const radius = layerWidth / 2;
      return [
        `<circle cx="${x + radius}" cy="${y + radius}" r="${radius}" fill="${fill}" fill-opacity="0.82" stroke="#29405f" stroke-width="3" />`,
        `<text x="${x + radius}" y="${y + radius + 8}" text-anchor="middle" font-size="18" fill="#17304d">${escapeXml(label)}</text>`
      ].join('');
    }

    return [
      `<rect x="${x}" y="${y}" rx="18" ry="18" width="${layerWidth}" height="${layerHeight}" fill="${fill}" fill-opacity="${layer.kind === 'baseboard' ? 0.35 : 0.78}" stroke="#29405f" stroke-width="3" />`,
      `<text x="${x + 16}" y="${y + 28}" font-size="18" fill="#17304d">${escapeXml(label)}</text>`
    ].join('');
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="100%" height="100%" fill="#f7fbff" />
  <g>
    ${shapes.join('\n    ')}
  </g>
</svg>`;
}

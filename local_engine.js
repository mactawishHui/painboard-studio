// Zero-Backend Browser Engine for Painboard Studio Web.
// Drop-in replacement for the local Node HTTP API using shared pure modules + localStorage.

import { buildExportBundle } from './shared/exporter.js';
import { generateDesign } from './shared/generate.js';
import { createProjectDocument, normalizeAssetSize } from './shared/project.js';
import { applyTextRevision } from './shared/revise.js';
import { renderDesignSvg } from './shared/render.js';

const STORAGE_PREFIX = 'painboard_studio_records_v1';

export const BOARD_PRESETS = [
  { id: 'shiliang', label: '食量痛 (160×120mm)', widthMm: 160, heightMm: 120 },
  { id: 'a5-ribbon', label: 'A5 丝带痛 (210×148mm)', widthMm: 210, heightMm: 148 },
  { id: 'dashiliang', label: '大食量双排 (240×160mm)', widthMm: 240, heightMm: 160 },
  { id: 'a4-landscape', label: 'A4 横痛 (297×210mm)', widthMm: 297, heightMm: 210 },
  { id: 'a4-portrait', label: 'A4 竖痛 (210×297mm)', widthMm: 210, heightMm: 297 },
  { id: 'backpack', label: '双肩大痛 (320×240mm)', widthMm: 320, heightMm: 240 }
];

function escapeXml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function renderPrintCutSvg(design, { includeRuler = true } = {}) {
  const w = Number(design.board.widthMm) || 210;
  const h = Number(design.board.heightMm) || 150;
  const pad = includeRuler ? 12 : 0;
  const totalW = w + pad * 2;
  const totalH = h + pad * 2;

  const ticks = [];
  if (includeRuler) {
    for (let x = 0; x <= w; x += 10) {
      const major = x % 50 === 0;
      ticks.push(`<line x1="${pad + x}" y1="${pad - (major ? 5 : 2.5)}" x2="${pad + x}" y2="${pad}" stroke="#475569" stroke-width="0.3" />`);
      if (major) {
        ticks.push(`<text x="${pad + x}" y="${pad - 6}" text-anchor="middle" font-size="3.2" fill="#334155">${x}</text>`);
      }
    }
    for (let y = 0; y <= h; y += 10) {
      const major = y % 50 === 0;
      ticks.push(`<line x1="${pad - (major ? 5 : 2.5)}" y1="${pad + y}" x2="${pad}" y2="${pad + y}" stroke="#475569" stroke-width="0.3" />`);
      if (major) {
        ticks.push(`<text x="${pad - 6}" y="${pad + y + 1.2}" text-anchor="end" font-size="3.2" fill="#334155">${y}</text>`);
      }
    }
  }

  const shapes = (design.layers || [])
    .filter((layer) => layer.visible !== false)
    .map((layer) => {
      const x = pad + layer.xMm;
      const y = pad + layer.yMm;
      const lw = layer.widthMm;
      const lh = layer.heightMm;
      const cx = x + lw / 2;
      const cy = y + lh / 2;
      const rot = layer.rotationDeg ? ` transform="rotate(${layer.rotationDeg} ${cx} ${cy})"` : '';
      const label = `${layer.materialType || layer.kind} (${Math.round(lw)}×${Math.round(lh)}mm)`;
      const isCircle = layer.kind === 'subject' && Math.abs(lw - lh) < 0.5;

      if (isCircle) {
        const r = lw / 2;
        return `<g${rot}>
          <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#db2777" stroke-width="0.45" stroke-dasharray="2,1.5" />
          <line x1="${cx - 3}" y1="${cy}" x2="${cx + 3}" y2="${cy}" stroke="#db2777" stroke-width="0.3" />
          <line x1="${cx}" y1="${cy - 3}" x2="${cx}" y2="${cy + 3}" stroke="#db2777" stroke-width="0.3" />
          <text x="${cx}" y="${cy + r + 3.5}" text-anchor="middle" font-size="3" fill="#0f172a">${escapeXml(label)}</text>
        </g>`;
      }

      return `<g${rot}>
        <rect x="${x}" y="${y}" width="${lw}" height="${lh}" rx="2" fill="none" stroke="${layer.kind === 'baseboard' ? '#0f172a' : '#2563eb'}" stroke-width="${layer.kind === 'baseboard' ? '0.6' : '0.4'}" stroke-dasharray="${layer.kind === 'baseboard' ? 'none' : '2.5,1.5'}" />
        <text x="${x + 2}" y="${y + 4.5}" font-size="3" fill="#0f172a">${escapeXml(label)}</text>
      </g>`;
    });

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}mm" height="${totalH}mm" viewBox="0 0 ${totalW} ${totalH}">
  <rect width="100%" height="100%" fill="#ffffff" />
  <rect x="${pad}" y="${pad}" width="${w}" height="${h}" fill="#f8fafc" stroke="#0f172a" stroke-width="0.5" />
  <g>${ticks.join('\n  ')}</g>
  <g>${shapes.join('\n  ')}</g>
  <text x="${pad}" y="${totalH - 3}" font-size="3.2" fill="#475569">Painboard Studio 1:1 真实毫米印刷定位图 (${w}×${h}mm) · 请以 100% 实际大小打印</text>
</svg>`;
}

export function buildPrintableGuideHtml(project, design, bundle, imageDataUrl) {
  const rows = bundle.inventories.items
    .map((item) => `<tr><td>${escapeXml(item.name)}</td><td>${escapeXml(item.category)}</td><td>${escapeXml(item.sizeLabel)}</td></tr>`)
    .join('');
  const steps = bundle.tutorial.steps
    .map((step, i) => `<li><strong>第 ${i + 1} 步 · ${escapeXml(step.title)}</strong>：${escapeXml(step.description)}</li>`)
    .join('');

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${escapeXml(project.name)} · 制作说明书</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif; color: #172538; max-width: 820px; margin: 24px auto; padding: 0 20px; line-height: 1.65; }
  h1 { font-size: 22px; margin-bottom: 6px; }
  .meta { display: flex; flex-wrap: wrap; gap: 10px; margin: 12px 0 18px; font-size: 13px; }
  .meta span { background: #eef6ff; border: 1px solid #cbdcf3; border-radius: 999px; padding: 4px 12px; }
  img { width: 100%; border: 1px solid #dbe4f0; border-radius: 12px; margin: 12px 0 18px; }
  table { width: 100%; border-collapse: collapse; margin: 10px 0 18px; font-size: 13px; }
  th, td { border: 1px solid #dbe4f0; padding: 8px 10px; text-align: left; }
  th { background: #f4f8fd; }
  @media print { .no-print { display: none; } body { margin: 0; } }
</style></head><body>
  <div class="no-print" style="margin-bottom:14px"><button onclick="window.print()" style="padding:8px 16px;border-radius:8px;border:0;background:#2563eb;color:#fff;cursor:pointer;font-weight:600">打印 / 另存为 PDF</button></div>
  <h1>${escapeXml(project.name)} · 痛板制作说明书</h1>
  <div class="meta">
    <span>成品尺寸：${escapeXml(bundle.summary.boardSizeLabel)}</span>
    <span>预算估算：${escapeXml(bundle.summary.costLabel)}</span>
    <span>制作耗时：${escapeXml(bundle.summary.durationLabel)}</span>
    <span>难度：${escapeXml(bundle.summary.difficultyLabel)}</span>
  </div>
  ${imageDataUrl ? `<img src="${imageDataUrl}" alt="痛板排版成品图" />` : ''}
  <h2>一、谷子与材料清单</h2>
  <table><thead><tr><th>名称</th><th>分类</th><th>毫米尺寸</th></tr></thead><tbody>${rows}</tbody></table>
  <h2>二、组装步骤教学</h2>
  <ol>${steps}</ol>
  <p style="font-size:12px;color:#64748b;margin-top:24px">由 Painboard Studio 生成 · 100% 本地浏览器处理</p>
</body></html>`;
}

export function createLocalEngine(storage = globalThis.localStorage) {
  const records = new Map();

  function loadAll() {
    try {
      const raw = storage?.getItem(STORAGE_PREFIX);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      for (const [id, rec] of Object.entries(parsed || {})) {
        records.set(id, rec);
      }
    } catch {}
  }

  function saveAll() {
    try {
      // Persist metadata without blowing up localStorage quota with giant base64 images
      const slim = {};
      for (const [id, rec] of records.entries()) {
        slim[id] = {
          project: {
            ...rec.project,
            assets: (rec.project.assets || []).map(({ imageDataUrl, processedImageDataUrl, ...rest }) => rest)
          },
          design: rec.design
        };
      }
      storage?.setItem(STORAGE_PREFIX, JSON.stringify(slim));
    } catch {}
  }

  loadAll();

  function routeMatch(pathname, pattern) {
    const a = pattern.split('/').filter(Boolean);
    const b = pathname.split('/').filter(Boolean);
    if (a.length !== b.length) return null;
    const params = {};
    for (let i = 0; i < a.length; i += 1) {
      if (a[i].startsWith(':')) params[a[i].slice(1)] = b[i];
      else if (a[i] !== b[i]) return null;
    }
    return params;
  }

  function makeBlobUrl(content, mime) {
    if (typeof Blob === 'undefined' || typeof URL?.createObjectURL !== 'function') return '';
    return URL.createObjectURL(new Blob([content], { type: mime }));
  }

  async function dispatch(pathname, { method = 'GET', body = {} } = {}) {
    if (method === 'GET' && pathname === '/api/bootstrap') return { ok: true };

    if (method === 'POST' && pathname === '/api/projects') {
      const project = createProjectDocument(body);
      records.set(project.id, { project, design: null });
      saveAll();
      return { project };
    }

    if (method === 'POST' && pathname === '/api/assets') {
      const record = records.get(body.projectId);
      if (!record) throw new Error('project-not-found');
      const asset = normalizeAssetSize(body.asset);
      record.project.assets.push(asset);
      const baseboard = record.project.assets.find((item) => item.category === 'baseboard');
      if (baseboard) {
        record.project.boardSpec.widthMm = baseboard.size.widthMm;
        record.project.boardSpec.heightMm = baseboard.size.heightMm;
        record.project.boardSpec.thicknessMm = baseboard.size.thicknessMm ?? record.project.boardSpec.thicknessMm;
      }
      saveAll();
      return { asset };
    }

    const cutoutMatch = routeMatch(pathname, '/api/assets/:assetId/cutout');
    if (method === 'POST' && cutoutMatch) {
      const record = records.get(body.projectId);
      if (!record) throw new Error('project-not-found');
      const asset = record.project.assets.find((item) => item.id === cutoutMatch.assetId);
      if (!asset) throw new Error('asset-not-found');
      asset.cutout = body.cutout ?? {};
      asset.crop = body.crop ?? null;
      saveAll();
      return { asset };
    }

    const generateMatch = routeMatch(pathname, '/api/projects/:projectId/generate');
    if (method === 'POST' && generateMatch) {
      const record = records.get(generateMatch.projectId);
      if (!record) throw new Error('project-not-found');
      record.design = generateDesign(record.project);
      saveAll();
      return { design: record.design };
    }

    const reviseMatch = routeMatch(pathname, '/api/projects/:projectId/revise-text');
    if (method === 'POST' && reviseMatch) {
      const record = records.get(reviseMatch.projectId);
      if (!record) throw new Error('project-not-found');
      record.design = applyTextRevision(
        record.project,
        record.design ?? generateDesign(record.project),
        body.instruction
      );
      saveAll();
      return { design: record.design };
    }

    const layersMatch = routeMatch(pathname, '/api/projects/:projectId/layers');
    if (method === 'PUT' && layersMatch) {
      const record = records.get(layersMatch.projectId);
      if (!record) throw new Error('project-not-found');
      record.design = record.design ?? generateDesign(record.project);
      record.design.layers = body.layers ?? record.design.layers;
      saveAll();
      return { design: record.design };
    }

    const exportMatch = routeMatch(pathname, '/api/projects/:projectId/export');
    if (method === 'POST' && exportMatch) {
      const record = records.get(exportMatch.projectId);
      if (!record) throw new Error('project-not-found');
      const design = record.design ?? generateDesign(record.project);
      record.design = design;
      saveAll();
      const bundle = buildExportBundle(record.project, design);
      const rendered = body.rendered || {};
      const svg = renderDesignSvg(design);
      const cutSvg = renderPrintCutSvg(design);
      const guideHtml = buildPrintableGuideHtml(record.project, design, bundle, rendered.finalImageDataUrl || '');
      const checklistLines = [
        `Painboard Studio 材料与尺寸清单`,
        `方案名称：${record.project.name}`,
        `成品尺寸：${bundle.summary.boardSizeLabel}`,
        `预算估算：${bundle.summary.costLabel}`,
        `预计耗时：${bundle.summary.durationLabel}`,
        `难度评级：${bundle.summary.difficultyLabel}`,
        '',
        '【素材清单】',
        ...bundle.inventories.items.map((item, idx) => `${idx + 1}. ${item.name} (${item.category}) — ${item.sizeLabel}`),
        '',
        '【推荐工具】',
        '剪刀、热熔胶枪、镊子、直尺、定位夹、透明鱼线'
      ];
      const checklistTxt = checklistLines.join('\n');

      return {
        bundle,
        isPro: !!body.isPro,
        svg,
        cutSvg,
        checklistTxt,
        urls: {
          finalImage: rendered.finalImageDataUrl || makeBlobUrl(svg, 'image/svg+xml;charset=utf-8'),
          explodedView: rendered.explodedViewDataUrl || makeBlobUrl(renderDesignSvg(design, { exploded: true }), 'image/svg+xml;charset=utf-8'),
          checklistTxt: makeBlobUrl(checklistTxt, 'text/plain;charset=utf-8'),
          cutTemplateSvg: makeBlobUrl(cutSvg, 'image/svg+xml;charset=utf-8'),
          tutorialHtml: makeBlobUrl(guideHtml, 'text/html;charset=utf-8'),
          manifest: makeBlobUrl(JSON.stringify(bundle, null, 2), 'application/json;charset=utf-8')
        }
      };
    }

    throw new Error(`not-found: ${pathname}`);
  }

  return { dispatch, records };
}

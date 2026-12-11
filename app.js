import { BOARD_PRESETS, createLocalEngine } from './local_engine.js';
import {
  PAINBOARD_CONFIG,
  activateProLicense,
  deactivateProLicense,
  loadProState
} from './pro_license.js';

const localEngine = createLocalEngine();

const state = {
  projectId: null,
  assets: [],
  design: null,
  exportResult: null,
  selectedLayerId: null,
  dragState: null,
  imageCache: new Map(),
  pro: { pro: false, id: null }
};

const projectForm = document.querySelector('#project-form');
const assetForm = document.querySelector('#asset-form');
const assetList = document.querySelector('#asset-list');
const canvas = document.querySelector('#preview-canvas');
const ctx = canvas.getContext('2d');
const layerList = document.querySelector('#layer-list');
const layerEditor = document.querySelector('#layer-editor');
const designSummary = document.querySelector('#design-summary');
const inventoryPanel = document.querySelector('#inventory-panel');
const exportPanel = document.querySelector('#export-panel');
const revisionInput = document.querySelector('#revision-input');

const MM_PADDING = { top: 30, left: 44, right: 40, bottom: 36 };

function uid(prefix) {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

function getProjectPayload() {
  const formData = new FormData(projectForm);
  return {
    name: formData.get('name')?.trim() || '我的痛板方案',
    brief: {
      stylePreset: formData.get('stylePreset'),
      stylePrompt: formData.get('stylePrompt')?.trim() || '',
      budgetTier: formData.get('budgetTier'),
      difficultyTier: formData.get('difficultyTier'),
      mode: formData.get('mode')
    },
    assets: state.assets.map((asset) => ({
      ...asset,
      imageDataUrl: asset.imageDataUrl ?? null,
      processedImageDataUrl: asset.processedImageDataUrl ?? null
    }))
  };
}

function getScale(board) {
  const usableWidth = canvas.width - MM_PADDING.left - MM_PADDING.right;
  const usableHeight = canvas.height - MM_PADDING.top - MM_PADDING.bottom;
  return Math.min(usableWidth / board.widthMm, usableHeight / board.heightMm);
}

function mmToCanvas(board, xMm, yMm) {
  const scale = getScale(board);
  return {
    x: MM_PADDING.left + xMm * scale,
    y: MM_PADDING.top + yMm * scale,
    scale
  };
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(value, max));
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(file);
  });
}

function loadImage(src) {
  if (!src) return Promise.resolve(null);
  if (!state.imageCache.has(src)) {
    state.imageCache.set(
      src,
      new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = reject;
        image.src = src;
      })
    );
  }
  return state.imageCache.get(src);
}

function colorDistance(a, b) {
  return Math.sqrt(
    (a[0] - b[0]) ** 2 +
      (a[1] - b[1]) ** 2 +
      (a[2] - b[2]) ** 2
  );
}

async function processAssetImage(dataUrl, { threshold, cropShape, insetPercent }) {
  const image = await loadImage(dataUrl);
  const workCanvas = document.createElement('canvas');
  workCanvas.width = image.naturalWidth;
  workCanvas.height = image.naturalHeight;
  const workCtx = workCanvas.getContext('2d');
  workCtx.drawImage(image, 0, 0);

  const imageData = workCtx.getImageData(0, 0, workCanvas.width, workCanvas.height);
  const { data } = imageData;
  const samples = [];
  const sampleStep = Math.max(1, Math.floor(Math.min(workCanvas.width, workCanvas.height) / 30));
  for (let x = 0; x < workCanvas.width; x += sampleStep) {
    samples.push(samplePixel(data, workCanvas.width, x, 0));
    samples.push(samplePixel(data, workCanvas.width, x, workCanvas.height - 1));
  }
  for (let y = 0; y < workCanvas.height; y += sampleStep) {
    samples.push(samplePixel(data, workCanvas.width, 0, y));
    samples.push(samplePixel(data, workCanvas.width, workCanvas.width - 1, y));
  }
  const average = samples.reduce(
    (sum, pixel) => [sum[0] + pixel[0], sum[1] + pixel[1], sum[2] + pixel[2]],
    [0, 0, 0]
  ).map((value) => value / samples.length);

  let minX = workCanvas.width;
  let minY = workCanvas.height;
  let maxX = 0;
  let maxY = 0;

  for (let y = 0; y < workCanvas.height; y += 1) {
    for (let x = 0; x < workCanvas.width; x += 1) {
      const index = (y * workCanvas.width + x) * 4;
      const pixel = [data[index], data[index + 1], data[index + 2]];
      const distance = colorDistance(pixel, average);
      if (distance < threshold) {
        data[index + 3] = 0;
        continue;
      }
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }

  workCtx.putImageData(imageData, 0, 0);

  const insetX = Math.round(workCanvas.width * (insetPercent / 100));
  const insetY = Math.round(workCanvas.height * (insetPercent / 100));
  workCtx.globalCompositeOperation = 'destination-in';
  workCtx.beginPath();
  if (cropShape === 'circle') {
    const radius = Math.min(workCanvas.width, workCanvas.height) / 2 - Math.max(insetX, insetY);
    workCtx.arc(workCanvas.width / 2, workCanvas.height / 2, radius, 0, Math.PI * 2);
  } else if (cropShape === 'roundedRect') {
    roundedRectPath(
      workCtx,
      insetX,
      insetY,
      workCanvas.width - insetX * 2,
      workCanvas.height - insetY * 2,
      Math.min(workCanvas.width, workCanvas.height) * 0.12
    );
  } else if (cropShape === 'rect') {
    workCtx.rect(
      insetX,
      insetY,
      workCanvas.width - insetX * 2,
      workCanvas.height - insetY * 2
    );
  } else {
    workCtx.rect(0, 0, workCanvas.width, workCanvas.height);
  }
  workCtx.fill();
  workCtx.globalCompositeOperation = 'source-over';

  const cropBounds =
    maxX > minX && maxY > minY
      ? { minX, minY, maxX, maxY }
      : { minX: 0, minY: 0, maxX: workCanvas.width, maxY: workCanvas.height };

  return {
    processedImageDataUrl: workCanvas.toDataURL('image/png'),
    cutout: {
      mode: 'edge-threshold',
      threshold,
      cropShape,
      insetPercent,
      bounds: cropBounds
    }
  };
}

function samplePixel(data, width, x, y) {
  const index = (y * width + x) * 4;
  return [data[index], data[index + 1], data[index + 2]];
}

function roundedRectPath(context, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  context.moveTo(x + r, y);
  context.arcTo(x + width, y, x + width, y + height, r);
  context.arcTo(x + width, y + height, x, y + height, r);
  context.arcTo(x, y + height, x, y, r);
  context.arcTo(x, y, x + width, y, r);
}

function buildSizeFromForm(formData) {
  const widthMm = Number(formData.get('widthMm')) || null;
  const heightMm = Number(formData.get('heightMm')) || null;
  const diameterMm = Number(formData.get('diameterMm')) || null;
  const lengthMm = Number(formData.get('lengthMm')) || null;
  return {
    widthMm,
    heightMm,
    diameterMm,
    lengthMm
  };
}

function sizeLabel(asset) {
  if (asset.size?.lengthMm) return `${asset.size.lengthMm} mm`;
  if (asset.size?.diameterMm) return `${asset.size.diameterMm} mm`;
  if (asset.size?.widthMm || asset.size?.heightMm) {
    return `${asset.size.widthMm || '?'} x ${asset.size.heightMm || '?'} mm`;
  }
  return '未填写尺寸';
}

async function addAsset(event) {
  event.preventDefault();
  const formData = new FormData(assetForm);
  const file = formData.get('assetFile');
  let imageDataUrl = null;
  let processedImageDataUrl = null;
  let cutout = null;

  if (file && file.size > 0) {
    imageDataUrl = await readFileAsDataUrl(file);
    const processed = await processAssetImage(imageDataUrl, {
      threshold: Number(formData.get('threshold') || 48),
      cropShape: formData.get('cropShape'),
      insetPercent: Number(formData.get('insetPercent') || 0)
    });
    processedImageDataUrl = processed.processedImageDataUrl;
    cutout = processed.cutout;
  }

  const asset = {
    id: uid('asset'),
    category: formData.get('category'),
    itemType: formData.get('itemType'),
    name: formData.get('assetName')?.trim() || formData.get('itemType'),
    description: formData.get('description')?.trim() || '',
    priority: formData.get('priority'),
    sizePreset: formData.get('sizePreset') || '',
    cropShape: formData.get('cropShape'),
    size: buildSizeFromForm(formData),
    imageDataUrl,
    processedImageDataUrl,
    cutout
  };

  state.assets.push(asset);
  assetForm.reset();
  assetForm.querySelector('[name="sizePreset"]').value = 'badge-58';
  assetForm.querySelector('[name="cropShape"]').value = 'custom';
  renderAssetList();
}

function renderAssetList() {
  if (!state.assets.length) {
    assetList.className = 'asset-list empty-state';
    assetList.textContent = '还没有素材。至少添加一件主体素材后再生成。';
    return;
  }

  const categoryLabels = { baseboard: '底板', subject: '主体', decoration: '装饰' };
  const priorityLabels = { primary: '主视觉', secondary: '辅助' };

  assetList.className = 'asset-list';
  assetList.innerHTML = '';
  state.assets.forEach((asset) => {
    const imgSrc = asset.processedImageDataUrl || asset.imageDataUrl || '';
    const thumbMarkup = imgSrc
      ? `<img class="asset-thumb" src="${imgSrc}" alt="${asset.name}" />`
      : `<div class="asset-thumb-board"><span>${categoryLabels[asset.category] || '素材'}</span><span>${sizeLabel(asset)}</span></div>`;

    const card = document.createElement('article');
    card.className = 'asset-card';
    card.innerHTML = `
      ${thumbMarkup}
      <div class="asset-card-body">
        <header>
          <div style="min-width:0">
            <strong>${asset.name}</strong>
            <div class="asset-card-sub">${categoryLabels[asset.category] || asset.category} · ${sizeLabel(asset)} · ${priorityLabels[asset.priority] || '辅助'}</div>
          </div>
          <div class="button-row" style="gap:6px;flex-wrap:nowrap">
            ${asset.imageDataUrl ? `<button class="mini-btn" type="button" data-recut="${asset.id}">抠图</button>` : ''}
            <button class="mini-btn" type="button" data-remove="${asset.id}">删除</button>
          </div>
        </header>
        ${asset.description ? `<div class="asset-meta"><span>${asset.description}</span></div>` : ''}
      </div>
    `;
    assetList.append(card);
  });

  assetList.querySelectorAll('[data-remove]').forEach((button) => {
    button.addEventListener('click', () => {
      state.assets = state.assets.filter((asset) => asset.id !== button.dataset.remove);
      renderAssetList();
      renderDesign();
    });
  });

  assetList.querySelectorAll('[data-recut]').forEach((button) => {
    button.addEventListener('click', async () => {
      const asset = state.assets.find((item) => item.id === button.dataset.recut);
      if (!asset?.imageDataUrl) return;
      const processed = await processAssetImage(asset.imageDataUrl, {
        threshold: asset.cutout?.threshold ?? 48,
        cropShape: asset.cutout?.cropShape ?? asset.cropShape ?? 'custom',
        insetPercent: asset.cutout?.insetPercent ?? 0
      });
      asset.processedImageDataUrl = processed.processedImageDataUrl;
      asset.cutout = processed.cutout;
      renderAssetList();
      renderDesign();
    });
  });
}

async function api(path, options = {}) {
  return localEngine.dispatch(path, {
    method: options.method ?? 'GET',
    body: options.body ?? {}
  });
}

async function syncAndGenerate() {
  if (!state.assets.some((asset) => asset.category === 'subject')) {
    alert('至少需要一件主体素材。');
    return;
  }

  const projectPayload = getProjectPayload();
  const created = await api('/api/projects', {
    method: 'POST',
    body: projectPayload
  });
  state.projectId = created.project.id;

  await Promise.all(
    state.assets
      .filter((asset) => asset.cutout)
      .map((asset) =>
        api(`/api/assets/${asset.id}/cutout`, {
          method: 'POST',
          body: {
            projectId: state.projectId,
            cutout: asset.cutout,
            crop: { shape: asset.cutout.cropShape, bounds: asset.cutout.bounds }
          }
        }).catch(() => null)
      )
  );

  const generated = await api(`/api/projects/${state.projectId}/generate`, {
    method: 'POST'
  });
  state.design = generated.design;
  state.selectedLayerId = state.design.layers.find((layer) => layer.kind === 'subject')?.id ?? null;
  state.exportResult = null;
  renderDesign();
}

function getAssetById(assetId) {
  return state.assets.find((asset) => asset.id === assetId);
}

async function drawLayer(board, layer, options = {}) {
  const { x, y, scale } = mmToCanvas(board, layer.xMm, layer.yMm);
  const width = layer.widthMm * scale;
  const height = layer.heightMm * scale;
  const asset = getAssetById(layer.assetId);
  const imageSource = asset?.processedImageDataUrl || asset?.imageDataUrl || null;

  ctx.save();
  ctx.translate(x + width / 2, y + height / 2);
  ctx.rotate((layer.rotationDeg * Math.PI) / 180);

  if (imageSource) {
    const image = await loadImage(imageSource);
    ctx.drawImage(image, -width / 2, -height / 2, width, height);
  } else {
    const fill =
      layer.kind === 'baseboard'
        ? state.design.palette.secondary
        : layer.materialType === 'ribbon'
          ? state.design.palette.primary
          : state.design.palette.accent;

    if (layer.materialType === 'ribbon') {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.roundRect(-width / 2, -height / 2, width, height, Math.min(height / 2, 22));
      ctx.fill();
    } else if (layer.materialType === 'flower') {
      ctx.fillStyle = fill;
      for (let petal = 0; petal < 5; petal += 1) {
        ctx.save();
        ctx.rotate((petal * Math.PI * 2) / 5);
        ctx.beginPath();
        ctx.ellipse(0, -height * 0.18, width * 0.18, height * 0.34, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = '#fff5d6';
      ctx.beginPath();
      ctx.arc(0, 0, Math.min(width, height) * 0.12, 0, Math.PI * 2);
      ctx.fill();
    } else if (layer.materialType === 'note') {
      ctx.fillStyle = '#fff8e8';
      ctx.strokeStyle = '#d1b173';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-width / 2, -height / 2, width, height, 12);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#8a6844';
      ctx.font = `${Math.max(12, height * 0.22)}px Avenir Next`;
      ctx.fillText('备注', -width / 2 + 12, 6);
    } else {
      ctx.fillStyle = fill;
      if (layer.widthMm === layer.heightMm) {
        ctx.beginPath();
        ctx.arc(0, 0, width / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.roundRect(-width / 2, -height / 2, width, height, 18);
        ctx.fill();
      }
    }
  }

  if (options.outline) {
    ctx.strokeStyle = 'rgba(39, 83, 143, 0.9)';
    ctx.lineWidth = 3;
    ctx.strokeRect(-width / 2 - 4, -height / 2 - 4, width + 8, height + 8);
  }

  ctx.restore();
}

function drawRulers(board) {
  const scale = getScale(board);
  const boardX = MM_PADDING.left;
  const boardY = MM_PADDING.top;
  const boardWidth = board.widthMm * scale;
  const boardHeight = board.heightMm * scale;

  ctx.fillStyle = '#f6f9ff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#edf3fc';
  ctx.fillRect(boardX - 28, boardY, 28, boardHeight);
  ctx.fillRect(boardX, boardY - 24, boardWidth, 24);

  ctx.strokeStyle = 'rgba(22, 50, 79, 0.18)';
  ctx.strokeRect(boardX, boardY, boardWidth, boardHeight);

  ctx.fillStyle = '#5a7596';
  ctx.font = '12px Avenir Next';
  for (let x = 0; x <= board.widthMm; x += 20) {
    const px = boardX + x * scale;
    ctx.strokeStyle = 'rgba(22, 50, 79, 0.08)';
    ctx.beginPath();
    ctx.moveTo(px, boardY);
    ctx.lineTo(px, boardY + boardHeight);
    ctx.stroke();
    ctx.fillText(`${x}`, px + 2, boardY - 8);
  }
  for (let y = 0; y <= board.heightMm; y += 20) {
    const py = boardY + y * scale;
    ctx.strokeStyle = 'rgba(22, 50, 79, 0.08)';
    ctx.beginPath();
    ctx.moveTo(boardX, py);
    ctx.lineTo(boardX + boardWidth, py);
    ctx.stroke();
    ctx.fillText(`${y}`, boardX - 24, py + 4);
  }
}

async function renderDesign() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!state.design) {
    drawEmptyCanvas();
    renderLayerList();
    renderInventory();
    renderExport();
    return;
  }

  drawRulers(state.design.board);
  for (const layer of state.design.layers.filter((item) => item.visible !== false)) {
    await drawLayer(state.design.board, layer, {
      outline: layer.id === state.selectedLayerId
    });
  }

  renderSummaryCards();
  renderLayerList();
  renderInventory();
  renderExport();
}

function drawEmptyCanvas() {
  ctx.fillStyle = '#f7fbff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#5a7596';
  ctx.font = '20px Baskerville';
  ctx.fillText('生成后会在这里显示基于真实尺寸的痛板预览', 120, 160);
  ctx.font = '14px Avenir Next';
  ctx.fillText('支持拖拽主体与装饰层，预览使用上传素材进行拼装。', 120, 194);
}

function renderSummaryCards() {
  designSummary.innerHTML = `
    <div class="summary-card"><div>成品尺寸</div><strong>${state.design.board.widthMm} x ${state.design.board.heightMm} mm</strong></div>
    <div class="summary-card"><div>预算区间</div><strong>${state.design.estimates.costMin}-${state.design.estimates.costMax}</strong></div>
    <div class="summary-card"><div>制作时长</div><strong>${state.design.estimates.durationMinutes} min</strong></div>
    <div class="summary-card"><div>难度指数</div><strong>${state.design.estimates.difficulty} / 5</strong></div>
  `;
}

function renderLayerList() {
  if (!state.design) {
    layerList.className = 'layer-list empty-state';
    layerList.textContent = '尚未生成图层。';
    layerEditor.className = 'layer-editor empty-state';
    layerEditor.textContent = '选择图层后可修改位置、尺寸、旋转与显隐。';
    return;
  }

  layerList.className = 'layer-list';
  layerList.innerHTML = '';
  state.design.layers.forEach((layer) => {
    const card = document.createElement('article');
    card.className = `layer-card ${layer.id === state.selectedLayerId ? 'active' : ''}`;
    card.innerHTML = `
      <header>
        <strong>${layer.kind} / ${layer.materialType}</strong>
        <button data-select-layer="${layer.id}">选中</button>
      </header>
      <div class="layer-meta">
        <div>x: ${Math.round(layer.xMm)} mm</div>
        <div>y: ${Math.round(layer.yMm)} mm</div>
        <div>w: ${Math.round(layer.widthMm)} mm</div>
        <div>h: ${Math.round(layer.heightMm)} mm</div>
      </div>
    `;
    layerList.append(card);
  });

  layerList.querySelectorAll('[data-select-layer]').forEach((button) => {
    button.addEventListener('click', () => {
      state.selectedLayerId = button.dataset.selectLayer;
      renderDesign();
    });
  });

  const currentLayer = state.design.layers.find((layer) => layer.id === state.selectedLayerId);
  if (!currentLayer) {
    layerEditor.className = 'layer-editor empty-state';
    layerEditor.textContent = '选择图层后可修改位置、尺寸、旋转与显隐。';
    return;
  }

  layerEditor.className = 'layer-editor';
  layerEditor.innerHTML = `
    <div class="layer-inline">
      <label><span>X mm</span><input data-layer-field="xMm" type="number" value="${Math.round(currentLayer.xMm)}" /></label>
      <label><span>Y mm</span><input data-layer-field="yMm" type="number" value="${Math.round(currentLayer.yMm)}" /></label>
      <label><span>宽 mm</span><input data-layer-field="widthMm" type="number" value="${Math.round(currentLayer.widthMm)}" /></label>
      <label><span>高 mm</span><input data-layer-field="heightMm" type="number" value="${Math.round(currentLayer.heightMm)}" /></label>
      <label><span>旋转</span><input data-layer-field="rotationDeg" type="number" value="${Math.round(currentLayer.rotationDeg || 0)}" /></label>
      <label><span>可见</span><select data-layer-field="visible"><option value="true" ${currentLayer.visible !== false ? 'selected' : ''}>显示</option><option value="false" ${currentLayer.visible === false ? 'selected' : ''}>隐藏</option></select></label>
    </div>
    <div class="button-row">
      <button data-delete-layer="${currentLayer.id}" ${currentLayer.kind === 'baseboard' ? 'disabled' : ''}>删除图层</button>
    </div>
  `;

  layerEditor.querySelectorAll('[data-layer-field]').forEach((input) => {
    input.addEventListener('change', () => {
      const field = input.dataset.layerField;
      currentLayer[field] = input.type === 'select-one' ? input.value === 'true' : Number(input.value);
      if (field === 'xMm') currentLayer.centerXMm = currentLayer.xMm + currentLayer.widthMm / 2;
      if (field === 'yMm') currentLayer.centerYMm = currentLayer.yMm + currentLayer.heightMm / 2;
      renderDesign();
    });
  });

  layerEditor.querySelector('[data-delete-layer]')?.addEventListener('click', () => {
    state.design.layers = state.design.layers.filter((layer) => layer.id !== currentLayer.id);
    state.selectedLayerId = state.design.layers[0]?.id ?? null;
    renderDesign();
  });
}

function renderInventory() {
  if (!state.design) {
    inventoryPanel.className = 'inventory-panel empty-state';
    inventoryPanel.textContent = '生成后会显示材料、工具、物品与估算信息。';
    return;
  }

  inventoryPanel.className = 'inventory-panel';
  const itemsMarkup = state.assets
    .map(
      (asset) => `
      <div class="inventory-card">
        <strong>${asset.name}</strong>
        <div>${asset.category} / ${asset.itemType}</div>
        <div>尺寸：${sizeLabel(asset)}</div>
        <div>描述：${asset.description || '无'}</div>
      </div>`
    )
    .join('');

  inventoryPanel.innerHTML = `
    <div class="inventory-card">
      <strong>材料清单</strong>
      <p>痛板、丝带、花托、蕾丝、角花等会按预算和难度估算补充。</p>
      <div>预算：${state.design.estimates.costMin}-${state.design.estimates.costMax}</div>
      <div>时长：${state.design.estimates.durationMinutes} min</div>
      <div>难度：${state.design.estimates.difficulty} / 5</div>
    </div>
    <div class="inventory-card">
      <strong>工具清单</strong>
      <p>剪刀、热熔胶枪、镊子、尺子、定位夹、透明线</p>
    </div>
    ${itemsMarkup}
  `;
}

function renderExport() {
  if (!state.exportResult) {
    exportPanel.className = 'export-panel empty-state';
    exportPanel.textContent = '导出结果会显示在这里（免费版含预览图，Pro 解锁 300DPI 无水印与 1:1 裁切图）。';
    return;
  }

  const isPro = !!state.pro.pro;
  exportPanel.className = 'export-panel';
  exportPanel.innerHTML = `
    <div class="export-card">
      <strong>${isPro ? 'Pro 印刷级导出成功' : '免费预览导出成功'}</strong>
      <p>${
        isPro
          ? '已解锁 300DPI 无水印 1:1 真实毫米印刷图、裁切定位 SVG 与可打印制作说明书。'
          : '免费预览图带轻水印；激活 Pro（早鸟 ¥19.9 终身买断）立即去水印并解锁 300DPI 印刷图 + 1:1 毫米裁切 SVG + 打印说明书。'
      }</p>
      <div class="link-list">
        <a href="${state.exportResult.urls.finalImage}" download="painboard-${isPro ? '300dpi-pro' : 'preview'}.png">${isPro ? '⬇ 300DPI 无水印印刷 PNG' : '⬇ 预览图 PNG（含水印）'}</a>
        <a href="${state.exportResult.urls.explodedView}" download="painboard-exploded.png">⬇ 分层结构图 PNG</a>
        ${state.exportResult.urls.checklistTxt ? `<a href="${state.exportResult.urls.checklistTxt}" download="painboard-checklist.txt">⬇ 材料与尺寸清单 TXT</a>` : ''}
        ${
          isPro
            ? `<a href="${state.exportResult.urls.cutTemplateSvg}" download="painboard-1to1-cut-mm.svg">⬇ 1:1 毫米标尺裁切图 SVG</a>
               <a href="${state.exportResult.urls.tutorialHtml}" target="_blank" rel="noopener">🖨 打开可打印制作说明书 (另存PDF)</a>
               <a href="${state.exportResult.urls.manifest}" download="painboard-bundle.json">⬇ 方案清单 JSON</a>`
            : `<div class="locked-list">
                 <span>🔒 300DPI 无水印 1:1 印刷 PNG（Pro）</span>
                 <span>🔒 1:1 毫米标尺裁切定位图 SVG（Pro）</span>
                 <span>🔒 打印级图文制作说明书 PDF（Pro）</span>
               </div>
               <button id="unlock-from-export" type="button" class="primary">🔓 激活 Pro 解锁 300DPI + 1:1 裁切图</button>`
        }
      </div>
    </div>
  `;
  exportPanel.querySelector('#unlock-from-export')?.addEventListener('click', () => {
    document.querySelector('#pro-modal')?.classList.remove('hidden');
    document.querySelector('#pro-key-input')?.focus();
  });
}

function findLayerAtPoint(event) {
  if (!state.design) return null;
  const rect = canvas.getBoundingClientRect();
  const pointerX = ((event.clientX - rect.left) / rect.width) * canvas.width;
  const pointerY = ((event.clientY - rect.top) / rect.height) * canvas.height;

  const ordered = state.design.layers.filter((layer) => layer.visible !== false).slice().reverse();
  for (const layer of ordered) {
    const { x, y, scale } = mmToCanvas(state.design.board, layer.xMm, layer.yMm);
    const width = layer.widthMm * scale;
    const height = layer.heightMm * scale;
    if (
      pointerX >= x &&
      pointerX <= x + width &&
      pointerY >= y &&
      pointerY <= y + height
    ) {
      return { layer, pointerX, pointerY, scale };
    }
  }
  return null;
}

canvas.addEventListener('pointerdown', (event) => {
  const hit = findLayerAtPoint(event);
  if (!hit || hit.layer.locked) return;
  state.selectedLayerId = hit.layer.id;
  state.dragState = {
    layerId: hit.layer.id,
    offsetX: hit.pointerX,
    offsetY: hit.pointerY
  };
  renderDesign();
});

canvas.addEventListener('pointermove', (event) => {
  if (!state.dragState || !state.design) return;
  const layer = state.design.layers.find((item) => item.id === state.dragState.layerId);
  if (!layer) return;

  const rect = canvas.getBoundingClientRect();
  const pointerX = ((event.clientX - rect.left) / rect.width) * canvas.width;
  const pointerY = ((event.clientY - rect.top) / rect.height) * canvas.height;
  const scale = getScale(state.design.board);
  const deltaX = (pointerX - state.dragState.offsetX) / scale;
  const deltaY = (pointerY - state.dragState.offsetY) / scale;

  layer.xMm = clamp(layer.xMm + deltaX, 0, state.design.board.widthMm - layer.widthMm);
  layer.yMm = clamp(layer.yMm + deltaY, 0, state.design.board.heightMm - layer.heightMm);
  layer.centerXMm = layer.xMm + layer.widthMm / 2;
  layer.centerYMm = layer.yMm + layer.heightMm / 2;
  state.dragState.offsetX = pointerX;
  state.dragState.offsetY = pointerY;
  renderDesign();
});

window.addEventListener('pointerup', () => {
  state.dragState = null;
});

async function saveLayers() {
  if (!state.projectId || !state.design) return;
  await api(`/api/projects/${state.projectId}/layers`, {
    method: 'PUT',
    body: { layers: state.design.layers }
  });
}

async function applyRevision() {
  if (!state.projectId) {
    alert('请先同步并生成方案。');
    return;
  }
  const instruction = revisionInput.value.trim();
  if (!instruction) return;
  const revised = await api(`/api/projects/${state.projectId}/revise-text`, {
    method: 'POST',
    body: { instruction }
  });
  state.design = revised.design;
  renderDesign();
}

function addGeneratedLayer(kind) {
  if (!state.design) return;
  const layer =
    kind === 'ribbon'
      ? {
          id: uid('layer'),
          kind: 'decoration',
          materialType: 'ribbon',
          xMm: 18,
          yMm: 18,
          widthMm: 120,
          heightMm: 16,
          rotationDeg: 6,
          visible: true,
          locked: false
        }
      : kind === 'flower'
        ? {
            id: uid('layer'),
            kind: 'decoration',
            materialType: 'flower',
            xMm: state.design.board.widthMm - 38,
            yMm: 22,
            widthMm: 26,
            heightMm: 26,
            rotationDeg: 0,
            visible: true,
            locked: false
          }
        : {
            id: uid('layer'),
            kind: 'decoration',
            materialType: 'note',
            xMm: 24,
            yMm: state.design.board.heightMm - 42,
            widthMm: 80,
            heightMm: 28,
            rotationDeg: -4,
            visible: true,
            locked: false
          };
  state.design.layers.push(layer);
  state.selectedLayerId = layer.id;
  renderDesign();
}

async function renderCanvasDataUrl(exploded = false, { isPro = false } = {}) {
  if (!state.design) return null;
  const tempCanvas = document.createElement('canvas');
  if (isPro && !exploded) {
    // True 300 DPI pixel size based on board physical millimeters (1 inch = 25.4 mm), capped safely for mobile browsers
    const pxW = Math.min(3600, Math.max(1800, Math.round((state.design.board.widthMm / 25.4) * 300)));
    const pxH = Math.min(3600, Math.max(1200, Math.round((state.design.board.heightMm / 25.4) * 300)));
    tempCanvas.width = pxW;
    tempCanvas.height = pxH;
  } else {
    tempCanvas.width = isPro ? 2000 : 1200;
    tempCanvas.height = isPro ? 1400 : 840;
  }
  const tempCtx = tempCanvas.getContext('2d');
  const previousCanvas = canvas;
  const original = { width: previousCanvas.width, height: previousCanvas.height };

  canvas.width = tempCanvas.width;
  canvas.height = tempCanvas.height;
  const originalState = structuredClone(state.design);

  if (exploded) {
    state.design.layers = state.design.layers.map((layer, index) => ({
      ...layer,
      yMm: layer.yMm + index * 6
    }));
  }

  await renderDesign();
  tempCtx.drawImage(canvas, 0, 0);

  if (!isPro) {
    tempCtx.save();
    tempCtx.fillStyle = 'rgba(23, 48, 77, 0.14)';
    tempCtx.font = 'bold 28px -apple-system, sans-serif';
    tempCtx.rotate(-Math.PI / 10);
    for (let y = 80; y < tempCanvas.height + 240; y += 180) {
      for (let x = -200; x < tempCanvas.width + 200; x += 420) {
        tempCtx.fillText('Painboard Studio 免费预览', x, y);
      }
    }
    tempCtx.restore();
  }

  canvas.width = original.width;
  canvas.height = original.height;
  state.design = originalState;
  await renderDesign();

  return tempCanvas.toDataURL('image/png');
}

async function exportArtifacts() {
  if (!state.projectId || !state.design) {
    alert('请先同步并生成方案。');
    return;
  }
  const isPro = !!state.pro.pro;
  const finalImageDataUrl = await renderCanvasDataUrl(false, { isPro });
  const explodedViewDataUrl = await renderCanvasDataUrl(true, { isPro });
  const result = await api(`/api/projects/${state.projectId}/export`, {
    method: 'POST',
    body: {
      isPro,
      rendered: {
        finalImageDataUrl,
        explodedViewDataUrl
      }
    }
  });
  state.exportResult = result;
  renderExport();
}

assetForm.addEventListener('submit', (event) => {
  addAsset(event).catch((error) => alert(error.message));
});

document.querySelector('#generate-button').addEventListener('click', () => {
  syncAndGenerate().catch((error) => alert(error.message));
});
document.querySelector('#save-layers-button').addEventListener('click', () => {
  saveLayers().catch((error) => alert(error.message));
});
document.querySelector('#revision-button').addEventListener('click', () => {
  applyRevision().catch((error) => alert(error.message));
});
document.querySelector('#export-button').addEventListener('click', () => {
  exportArtifacts().catch((error) => alert(error.message));
});

document.querySelectorAll('[data-add-layer]').forEach((button) => {
  button.addEventListener('click', () => addGeneratedLayer(button.dataset.addLayer));
});

function makeDemoBadgeSvg(title, c1, c2, emoji) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 320 320">
    <defs><radialGradient id="g" cx="35%" cy="30%" r="70%"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></radialGradient></defs>
    <circle cx="160" cy="160" r="152" fill="url(#g)" stroke="#ffffff" stroke-width="10"/>
    <circle cx="160" cy="160" r="134" fill="none" stroke="rgba(255,255,255,0.55)" stroke-width="3" stroke-dasharray="8 6"/>
    <text x="160" y="155" text-anchor="middle" font-size="78">${emoji}</text>
    <text x="160" y="232" text-anchor="middle" font-size="24" font-weight="700" fill="#ffffff" font-family="sans-serif">${title}</text>
  </svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

const DEMO_THEMES = {
  ocean: {
    presetId: 'a5-ribbon',
    stylePreset: 'ocean',
    projectName: '海蓝珍珠 A5 丝带痛板示例',
    boardName: 'A5 丝带痛内板',
    boardDesc: '海蓝珍珠丝绒底板',
    widthMm: 210,
    heightMm: 148,
    subjects: [
      { name: '主视觉 75mm 烫金吧唧', desc: '中心主推谷子', priority: 'primary', sizePreset: 'badge-75', d: 75, badge: ['主推 75mm', '#7dd3fc', '#1d4ed8', '🌊'] },
      { name: '左副谷 58mm 吧唧', desc: '浅蓝星海双闪', priority: 'secondary', sizePreset: 'badge-58', d: 58, badge: ['星海 58mm', '#bae6fd', '#0284c7', '🐚'] },
      { name: '右副谷 58mm 吧唧', desc: '珍珠贝壳双闪', priority: 'secondary', sizePreset: 'badge-58', d: 58, badge: ['珍珠 58mm', '#e0f2fe', '#0369a1', '🫧'] }
    ]
  },
  sweet: {
    presetId: 'a5-ribbon',
    stylePreset: 'sweet',
    projectName: '草莓奶油 A5 甜系痛板示例',
    boardName: 'A5 丝带痛内板',
    boardDesc: '奶油粉蕾丝底板',
    widthMm: 210,
    heightMm: 148,
    subjects: [
      { name: '主推 75mm 草莓立绘吧唧', desc: '粉金烫边主视觉', priority: 'primary', sizePreset: 'badge-75', d: 75, badge: ['主推 75mm', '#fbcfe8', '#db2777', '🍓'] },
      { name: '左副谷 58mm 缎带吧唧', desc: '樱花粉细闪', priority: 'secondary', sizePreset: 'badge-58', d: 58, badge: ['樱花 58mm', '#fce7f3', '#ec4899', '🎀'] },
      { name: '右副谷 58mm 蝴蝶结吧唧', desc: '奶油白双闪', priority: 'secondary', sizePreset: 'badge-58', d: 58, badge: ['奶油 58mm', '#ffe4e6', '#e11d48', '🍰'] }
    ]
  },
  gothic: {
    presetId: 'shiliang',
    stylePreset: 'gothic',
    projectName: '暗夜蔷薇 食量痛板示例',
    boardName: '食量痛内板 (160×120mm)',
    boardDesc: '黑丝绒暗纹底板',
    widthMm: 160,
    heightMm: 120,
    subjects: [
      { name: '主推 58mm 暗夜黑金吧唧', desc: '十字蔷薇烫银', priority: 'primary', sizePreset: 'badge-58', d: 58, badge: ['主推 58mm', '#7f1d1d', '#111827', '🥀'] },
      { name: '左副谷 44mm 蝙蝠徽章', desc: '酒红反光吧唧', priority: 'secondary', sizePreset: 'badge-44', d: 44, badge: ['暗夜 44mm', '#991b1b', '#1f2937', '🦇'] },
      { name: '右副谷 44mm 银月徽章', desc: '暗银闪底吧唧', priority: 'secondary', sizePreset: 'badge-44', d: 44, badge: ['银月 44mm', '#4c1d95', '#0f172a', '🌙'] }
    ]
  }
};

let activeBoardPresetId = 'a5-ribbon';

async function loadThemeDemo(themeKey = 'ocean') {
  const theme = DEMO_THEMES[themeKey] || DEMO_THEMES.ocean;
  activeBoardPresetId = theme.presetId;
  renderBoardPresets();
  syncCustomBoardInputs(theme.widthMm, theme.heightMm);

  state.assets = [
    {
      id: uid('asset'),
      category: 'baseboard',
      itemType: 'ita-bag-board',
      name: theme.boardName,
      description: theme.boardDesc,
      priority: 'secondary',
      sizePreset: '',
      cropShape: 'rect',
      size: { widthMm: theme.widthMm, heightMm: theme.heightMm, thicknessMm: 3 },
      imageDataUrl: null,
      processedImageDataUrl: null,
      cutout: null
    },
    ...theme.subjects.map((sub) => {
      const svgUrl = makeDemoBadgeSvg(...sub.badge);
      return {
        id: uid('asset'),
        category: 'subject',
        itemType: 'badge',
        name: sub.name,
        description: sub.desc,
        priority: sub.priority,
        sizePreset: sub.sizePreset,
        cropShape: 'circle',
        size: { diameterMm: sub.d, widthMm: sub.d, heightMm: sub.d },
        imageDataUrl: svgUrl,
        processedImageDataUrl: svgUrl,
        cutout: { cropShape: 'circle' }
      };
    })
  ];
  projectForm.querySelector('[name="name"]').value = theme.projectName;
  projectForm.querySelector('[name="stylePreset"]').value = theme.stylePreset;
  renderAssetList();
  await syncAndGenerate();
}

function syncCustomBoardInputs(w, h) {
  const wInput = document.querySelector('#custom-board-w');
  const hInput = document.querySelector('#custom-board-h');
  if (wInput) wInput.value = String(Math.round(w));
  if (hInput) hInput.value = String(Math.round(h));
}

function applyBoardPreset(preset) {
  activeBoardPresetId = preset.id;
  renderBoardPresets();
  syncCustomBoardInputs(preset.widthMm, preset.heightMm);
  const existing = state.assets.find((a) => a.category === 'baseboard');
  if (existing) {
    existing.name = preset.label;
    existing.size = { widthMm: preset.widthMm, heightMm: preset.heightMm, thicknessMm: 3 };
  } else {
    state.assets.unshift({
      id: uid('asset'),
      category: 'baseboard',
      itemType: 'ita-bag-board',
      name: preset.label,
      description: '预设痛包内板尺寸',
      priority: 'secondary',
      sizePreset: '',
      cropShape: 'rect',
      size: { widthMm: preset.widthMm, heightMm: preset.heightMm, thicknessMm: 3 },
      imageDataUrl: null,
      processedImageDataUrl: null,
      cutout: null
    });
  }
  renderAssetList();
  if (state.assets.some((a) => a.category === 'subject')) {
    syncAndGenerate().catch((err) => alert(err.message));
  }
}

function renderBoardPresets() {
  const host = document.querySelector('#board-preset-row');
  if (!host) return;
  host.innerHTML = '';
  for (const preset of BOARD_PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = preset.id === activeBoardPresetId ? 'active-preset' : '';
    btn.textContent = preset.label;
    btn.addEventListener('click', () => applyBoardPreset(preset));
    host.append(btn);
  }
}

function updateProUi() {
  const badge = document.querySelector('#pro-status-badge');
  const openBtn = document.querySelector('#open-pro-button');
  const exportBtn = document.querySelector('#export-button');
  const buyLink = document.querySelector('#buy-pro-link');
  if (buyLink) buyLink.href = PAINBOARD_CONFIG.checkoutUrl;
  if (state.pro.pro) {
    if (badge) badge.textContent = `Pro 已激活 · ${state.pro.id}`;
    if (openBtn) openBtn.textContent = '✅ Pro 印刷版已激活';
    if (exportBtn) exportBtn.textContent = '导出 300DPI / SVG / PDF';
  } else {
    if (badge) badge.textContent = '免费版 · 预览带水印';
    if (openBtn) openBtn.textContent = `🔓 激活 Pro 无水印印刷版（早鸟 ${PAINBOARD_CONFIG.earlyBirdPriceCny}）`;
    if (exportBtn) exportBtn.textContent = '导出预览与清单';
  }
  renderExport();
}

document.querySelectorAll('[data-demo]').forEach((button) => {
  button.addEventListener('click', () => {
    document.querySelectorAll('[data-demo]').forEach((b) => b.classList.remove('primary'));
    button.classList.add('primary');
    loadThemeDemo(button.dataset.demo).catch((error) => alert(error.message));
  });
});

document.querySelector('#apply-custom-board')?.addEventListener('click', () => {
  const w = clamp(Number(document.querySelector('#custom-board-w')?.value) || 210, 80, 500);
  const h = clamp(Number(document.querySelector('#custom-board-h')?.value) || 148, 80, 500);
  applyBoardPreset({
    id: 'custom',
    label: `自定义痛板 (${w}×${h}mm)`,
    widthMm: w,
    heightMm: h
  });
});
document.querySelector('#clear-assets-button')?.addEventListener('click', () => {
  state.assets = [];
  state.design = null;
  state.exportResult = null;
  state.selectedLayerId = null;
  renderAssetList();
  renderDesign();
  renderInventory();
  renderExport();
});
document.querySelector('#open-pro-button')?.addEventListener('click', () => {
  document.querySelector('#pro-modal')?.classList.toggle('hidden');
});
document.querySelector('#close-pro-button')?.addEventListener('click', () => {
  document.querySelector('#pro-modal')?.classList.add('hidden');
});
document.querySelector('#activate-pro-button')?.addEventListener('click', async () => {
  const input = document.querySelector('#pro-key-input');
  const statusEl = document.querySelector('#pro-key-status');
  const res = await activateProLicense(input?.value || '');
  if (res.valid) {
    state.pro = { pro: true, id: res.id };
    if (input) input.value = '';
    if (statusEl) statusEl.textContent = `激活成功！已永久解锁 300DPI 无水印导出与 1:1 裁切图（ID: ${res.id}）。`;
    updateProUi();
  } else {
    if (statusEl) statusEl.textContent = '激活码无效，请检查是否完整复制了 PBRD-PRO-… 激活码。';
  }
});

renderBoardPresets();
loadProState().then((res) => {
  state.pro = res;
  updateProUi();
});
// Auto-load a rich interactive demo on first visit so visitors get an instant 0.5s Aha moment
loadThemeDemo('ocean').catch(() => {
  renderAssetList();
  renderDesign();
});

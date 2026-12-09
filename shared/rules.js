export const SIZE_PRESETS = {
  'badge-44': { diameterMm: 44, widthMm: 44, heightMm: 44, shape: 'circle' },
  'badge-58': { diameterMm: 58, widthMm: 58, heightMm: 58, shape: 'circle' },
  'badge-75': { diameterMm: 75, widthMm: 75, heightMm: 75, shape: 'circle' },
  postcard: { widthMm: 100, heightMm: 148, shape: 'rect' },
  pass: { widthMm: 70, heightMm: 110, shape: 'rect' },
  standee: { widthMm: 70, heightMm: 160, shape: 'custom' }
};

export const STYLE_PRESETS = {
  sweet: {
    name: 'sweet',
    palette: { primary: '#f6b9d0', secondary: '#fff2f7', accent: '#d67192' },
    materials: ['lace', 'ribbon', 'pearl']
  },
  gothic: {
    name: 'gothic',
    palette: { primary: '#5e2336', secondary: '#1c1a1d', accent: '#ba294d' },
    materials: ['ribbon', 'lace', 'metal']
  },
  vintage: {
    name: 'vintage',
    palette: { primary: '#ac8c68', secondary: '#f5e6d3', accent: '#72553a' },
    materials: ['paper', 'lace', 'flower']
  },
  dreamy: {
    name: 'dreamy',
    palette: { primary: '#bba7ff', secondary: '#f8f5ff', accent: '#8f79da' },
    materials: ['ribbon', 'pearl', 'glitter']
  },
  ocean: {
    name: 'ocean',
    palette: { primary: '#8bb8ff', secondary: '#f4fbff', accent: '#4f7fe3' },
    materials: ['ribbon', 'pearl', 'flower']
  },
  academy: {
    name: 'academy',
    palette: { primary: '#809ab3', secondary: '#f7f6f2', accent: '#30455d' },
    materials: ['paper', 'ribbon', 'lace']
  },
  festival: {
    name: 'festival',
    palette: { primary: '#ea6767', secondary: '#fff8ea', accent: '#9b2d2d' },
    materials: ['ribbon', 'flower', 'paper']
  }
};

export const BUDGET_TIERS = ['30-60', '60-100', '100-150', '150-200', '200-300', '300+'];

export const COST_BY_BUDGET = {
  '30-60': { min: 30, max: 60, decorationCount: 2, tutorialMinutes: 45 },
  '60-100': { min: 60, max: 100, decorationCount: 3, tutorialMinutes: 60 },
  '100-150': { min: 100, max: 150, decorationCount: 4, tutorialMinutes: 90 },
  '150-200': { min: 150, max: 200, decorationCount: 5, tutorialMinutes: 120 },
  '200-300': { min: 200, max: 300, decorationCount: 6, tutorialMinutes: 150 },
  '300+': { min: 300, max: 450, decorationCount: 8, tutorialMinutes: 180 }
};

export const DEFAULT_BOARD = {
  material: 'eva+pvc',
  shape: 'rect',
  widthMm: 210,
  heightMm: 297,
  thicknessMm: 5
};

export const TOOL_CATALOG = [
  '剪刀',
  '热熔胶枪',
  '镊子',
  '尺子',
  '定位夹',
  '透明线'
];

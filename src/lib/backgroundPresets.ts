export type PhotoBackgroundPreset =
  | 'pc_workshop'
  | 'motherboard_macro'
  | 'watercooled_rig'
  | 'server_datacenter';

export type PatternBackgroundPreset = 'blueprint' | 'aurora' | 'circuit' | 'solid';

export type WorkspaceBackgroundPreset = PhotoBackgroundPreset | PatternBackgroundPreset;

export interface BackgroundPresetMeta {
  id: WorkspaceBackgroundPreset;
  kind: 'photo' | 'pattern';
  label: string;
  description: string;
  fallbackGradient: string;
  accentHex: string;
}

export const WORKSPACE_BACKGROUND_PRESETS: BackgroundPresetMeta[] = [
  {
    id: 'pc_workshop',
    kind: 'photo',
    label: 'Meja Perakitan PC',
    description:
      'Foto studio meja perakitan komputer lengkap dengan motherboard, GPU, dan perangkat servis presisi.',
    fallbackGradient:
      'radial-gradient(circle at 22% 18%, rgba(14, 165, 233, 0.28), transparent 56%), linear-gradient(135deg, #0f172a 0%, #1e293b 52%, #0c192c 100%)',
    accentHex: '#0ea5e9',
  },
  {
    id: 'motherboard_macro',
    kind: 'photo',
    label: 'Arsitektur Motherboard',
    description:
      'Foto makro VRM heatsink, pipa pendingin tembaga, soket prosesor, dan jalur sirkuit motherboard.',
    fallbackGradient:
      'radial-gradient(circle at 75% 22%, rgba(99, 102, 241, 0.28), transparent 56%), linear-gradient(135deg, #0b1120 0%, #172033 55%, #090d16 100%)',
    accentHex: '#6366f1',
  },
  {
    id: 'watercooled_rig',
    kind: 'photo',
    label: 'Workstation Pendingin Cair',
    description:
      'Foto PC workstation aluminium berkaca tempered dengan sistem pendingin cair rigid dan blok presisi.',
    fallbackGradient:
      'radial-gradient(circle at 50% 25%, rgba(6, 182, 212, 0.30), transparent 58%), linear-gradient(135deg, #0c1726 0%, #13283d 52%, #08101c 100%)',
    accentHex: '#06b6d4',
  },
  {
    id: 'server_datacenter',
    kind: 'photo',
    label: 'Ruang Server & Komputasi',
    description:
      'Foto koridor laboratorium komputasi dan rak server baja berlubang dengan pencahayaan biru lembut.',
    fallbackGradient:
      'radial-gradient(circle at 78% 20%, rgba(56, 189, 248, 0.26), transparent 55%), linear-gradient(135deg, #0a1322 0%, #162235 52%, #09101a 100%)',
    accentHex: '#38bdf8',
  },
  {
    id: 'blueprint',
    kind: 'pattern',
    label: 'Cetak Biru Bengkel',
    description: 'Kisi teknikal presisi dengan pendar cahaya biru baja lembut.',
    fallbackGradient:
      'radial-gradient(circle at 80% 15%, rgba(14, 165, 233, 0.22), transparent 60%), linear-gradient(135deg, #070b14 0%, #0f172a 100%)',
    accentHex: '#0ea5e9',
  },
  {
    id: 'aurora',
    kind: 'pattern',
    label: 'Aurora Baja',
    description: 'Gradasi atmosferik halus bernuansa biru baja & zamrud tanpa garis kisi.',
    fallbackGradient:
      'radial-gradient(circle at 20% 15%, rgba(14, 165, 233, 0.26), transparent 60%), radial-gradient(circle at 85% 85%, rgba(16, 185, 129, 0.22), transparent 58%), #060a13',
    accentHex: '#10b981',
  },
  {
    id: 'circuit',
    kind: 'pattern',
    label: 'Jalur PCB Presisi',
    description: 'Motif jalur sirkuit motherboard halus khas bengkel hardware PC.',
    fallbackGradient:
      'radial-gradient(circle at 78% 12%, rgba(14, 165, 233, 0.22), transparent 60%), linear-gradient(135deg, #070b14 0%, #10192b 100%)',
    accentHex: '#38bdf8',
  },
  {
    id: 'solid',
    kind: 'pattern',
    label: 'Minimalis Polos',
    description: 'Latar belakang solid netral untuk fokus maksimal pada angka keuangan.',
    fallbackGradient: 'linear-gradient(135deg, #090e17 0%, #111827 100%)',
    accentHex: '#64748b',
  },
];

export const PHOTO_BACKGROUND_PRESETS: BackgroundPresetMeta[] =
  WORKSPACE_BACKGROUND_PRESETS.filter((preset) => preset.kind === 'photo');

export const PATTERN_BACKGROUND_PRESETS: BackgroundPresetMeta[] =
  WORKSPACE_BACKGROUND_PRESETS.filter((preset) => preset.kind === 'pattern');

const BG_STORAGE_KEY = 'pcbs2_workspace_bg_preset';
const THEME_STORAGE_KEY = 'pcbs2_workspace_theme_dark';

export function isPhotoBackgroundPreset(
  value: WorkspaceBackgroundPreset
): value is PhotoBackgroundPreset {
  return (
    value === 'pc_workshop' ||
    value === 'motherboard_macro' ||
    value === 'watercooled_rig' ||
    value === 'server_datacenter'
  );
}

export function getBackgroundPresetMeta(id: WorkspaceBackgroundPreset): BackgroundPresetMeta {
  return (
    WORKSPACE_BACKGROUND_PRESETS.find((preset) => preset.id === id) ??
    WORKSPACE_BACKGROUND_PRESETS[0]
  );
}

export function isValidBackgroundPreset(value: string | null): value is WorkspaceBackgroundPreset {
  return (
    value === 'pc_workshop' ||
    value === 'motherboard_macro' ||
    value === 'watercooled_rig' ||
    value === 'server_datacenter' ||
    value === 'blueprint' ||
    value === 'aurora' ||
    value === 'circuit' ||
    value === 'solid'
  );
}

export function loadStoredBackgroundPreset(): WorkspaceBackgroundPreset {
  if (typeof window === 'undefined') return 'blueprint';
  try {
    const raw = window.localStorage.getItem(BG_STORAGE_KEY);
    return isValidBackgroundPreset(raw) ? raw : 'blueprint';
  } catch {
    return 'blueprint';
  }
}

export function saveStoredBackgroundPreset(preset: WorkspaceBackgroundPreset): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BG_STORAGE_KEY, preset);
  } catch {
    // ignore storage quota errors
  }
}

export function loadStoredDarkTheme(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'light') return false;
    if (raw === 'dark') return true;
    return true;
  } catch {
    return true;
  }
}

export function saveStoredDarkTheme(isDark: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
  } catch {
    // ignore
  }
}

import pcWorkshopImg from '../assets/images/theme_pc_workshop_1795773559311.jpg';
import motherboardMacroImg from '../assets/images/theme_motherboard_macro_1795773559728.jpg';
import watercooledRigImg from '../assets/images/theme_watercooled_rig_1795773559837.jpg';
import serverComputeImg from '../assets/images/theme_server_compute_1795773561350.jpg';
import {
  isPhotoBackgroundPreset,
  type PhotoBackgroundPreset,
  type WorkspaceBackgroundPreset,
} from './backgroundPresets.ts';

export const PHOTO_THEME_IMAGE_MAP: Record<PhotoBackgroundPreset, string> = {
  pc_workshop: pcWorkshopImg,
  motherboard_macro: motherboardMacroImg,
  watercooled_rig: watercooledRigImg,
  server_datacenter: serverComputeImg,
};

export function getThemeBackgroundImageSrc(
  preset: WorkspaceBackgroundPreset
): string | null {
  if (!isPhotoBackgroundPreset(preset)) return null;
  return PHOTO_THEME_IMAGE_MAP[preset];
}

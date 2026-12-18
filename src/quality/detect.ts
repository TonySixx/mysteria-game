import type { QualityTier } from './tiers';

/** What we can learn about the device without rendering anything. */
export interface DeviceInfo {
  /** Coarse primary pointer (phones/tablets). */
  touch: boolean;
  /** Smallest screen side in CSS px. */
  minScreenSide: number;
  devicePixelRatio: number;
  /** navigator.deviceMemory (GB), when the browser exposes it. */
  memoryGB?: number;
  cores?: number;
  /** WEBGL_debug_renderer_info unmasked renderer, when available. */
  gpu?: string;
  /** User asked the OS to save data / reduce work. */
  saveData?: boolean;
}

const WEAK_GPU = /(mali-[gt]\d|adreno \(tm\) [3-5]\d\d|powervr|intel\(r\) (hd|uhd) graphics [2-6]\d\d|swiftshader|llvmpipe|software)/i;
const STRONG_GPU = /(geforce (rtx|gtx 1[06-9])|radeon (rx|pro)|apple m[1-9]|nvidia|adreno \(tm\) (7[3-9]\d|8\d\d))/i;

/**
 * Initial tier guess. Auto mode then adjusts at runtime (frame-time monitor steps down one
 * tier after sustained drops and remembers it per device in settings).
 */
export function detectTier(info: DeviceInfo): QualityTier {
  if (info.saveData) return 'low';
  const gpu = info.gpu ?? '';
  if (WEAK_GPU.test(gpu)) return 'low';
  const phone = info.touch && info.minScreenSide < 600;
  if (phone) {
    if ((info.memoryGB ?? 4) <= 3 || (info.cores ?? 8) <= 4) return 'low';
    return /apple gpu|adreno \(tm\) (7[3-9]\d|8\d\d)/i.test(gpu) ? 'medium' : 'low';
  }
  if (info.touch) return (info.memoryGB ?? 4) >= 6 ? 'medium' : 'low';
  if (STRONG_GPU.test(gpu)) return 'high';
  if ((info.memoryGB ?? 8) <= 4 || (info.cores ?? 8) <= 2) return 'low';
  return 'medium';
}

/** Reads DeviceInfo from the browser (one tiny throwaway WebGL context for the GPU string). */
export function readDeviceInfo(): DeviceInfo {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  let gpu: string | undefined;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (gl) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    gpu = undefined;
  }
  return {
    touch: window.matchMedia?.('(pointer: coarse)').matches ?? false,
    minScreenSide: Math.min(window.screen?.width ?? 1280, window.screen?.height ?? 720),
    devicePixelRatio: window.devicePixelRatio || 1,
    memoryGB: nav.deviceMemory,
    cores: nav.hardwareConcurrency,
    gpu,
    saveData: nav.connection?.saveData,
  };
}

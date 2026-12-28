import {
  PRESS_TEST_MAX_PHOTO_BYTES,
  PRESS_TEST_MAX_PHOTO_DATA_URL_LENGTH,
} from '../../shared/types/pressTest';
import { estimateDataUrlBytes } from '../../domain/pressTest/pressTestLogic';

/**
 * Mengompresi foto bukti bocor di sisi browser agar muat di bawah batas ±205 KB per foto
 * (sesuai catatan pada form dan aman untuk batas ukuran dokumen Firestore 1 MB).
 */
export async function compressLeakPhotoFile(file: File): Promise<{
  dataUrl?: string;
  sizeBytes?: number;
  error?: string;
}> {
  if (!file.type.startsWith('image/')) {
    return { error: 'File harus berupa gambar (JPG, PNG, atau WebP).' };
  }

  let img: HTMLImageElement;
  try {
    const objectUrl = URL.createObjectURL(file);
    img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(el);
      };
      el.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Gagal membaca gambar.'));
      };
      el.src = objectUrl;
    });
  } catch {
    return { error: 'Gagal memuat foto yang dipilih.' };
  }

  const maxDimensionSteps = [1280, 1024, 840, 680];
  const qualitySteps = [0.78, 0.65, 0.52, 0.4];

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { error: 'Browser tidak mendukung kompresi foto otomatis.' };
  }

  for (const maxDim of maxDimensionSteps) {
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    canvas.width = width;
    canvas.height = height;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    for (const quality of qualitySteps) {
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      const sizeBytes = estimateDataUrlBytes(dataUrl);
      if (
        sizeBytes <= PRESS_TEST_MAX_PHOTO_BYTES &&
        dataUrl.length <= PRESS_TEST_MAX_PHOTO_DATA_URL_LENGTH
      ) {
        return { dataUrl, sizeBytes };
      }
    }
  }

  return {
    error: 'Foto terlalu besar setelah dikompresi. Coba ambil ulang dengan resolusi lebih kecil.',
  };
}

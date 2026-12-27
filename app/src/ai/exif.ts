/**
 * 上传前重编码：不传原图，只用 canvas 重新编码后的 JPEG。
 * 目的：剥离 EXIF（含 GPS）、修正方向、把长边压到 1568、失败就报错让用户重拍。
 */
export const MAX_EDGE = 1568;
export const JPEG_QUALITY = 0.85;

export class ImageDecodeError extends Error {
  constructor(message = '这张图读不出来（可能是 HEIC 或已损坏），请重拍') {
    super(message);
    this.name = 'ImageDecodeError';
  }
}

export interface Reencoded {
  blob: Blob;
  /** 只用于本地预览与上传，不含任何元数据 */
  dataUrl: string;
  width: number;
  height: number;
  bytes: number;
}

export async function reencodeImage(input: Blob): Promise<Reencoded> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(input, { imageOrientation: 'from-image' });
  } catch {
    throw new ImageDecodeError();
  }

  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new ImageDecodeError('画布不可用，请重拍');

  // 白底：透明 PNG 转 JPEG 不至于变黑
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/jpeg', JPEG_QUALITY),
  );
  if (!blob || blob.type !== 'image/jpeg') {
    throw new ImageDecodeError('重编码失败，请重拍');
  }

  const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
  return { blob, dataUrl, width, height, bytes: blob.size };
}

/** 运行时校验：适配器只接受这种本地重编码产物 */
export function isReencodedJpeg(value: string): boolean {
  return value.startsWith('data:image/jpeg;base64,') && value.length > 64 && value.length < 8 * 1024 * 1024;
}

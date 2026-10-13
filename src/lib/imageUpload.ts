export const MAX_IMAGE_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB
export const MAX_IMAGE_DIMENSION_PX = 1200;
export const IMAGE_COMPRESSION_QUALITY = 0.82;

/**
 * Compresses an image file (PNG, JPEG, WebP, GIF, etc.) to a lightweight
 * Data URL (scaled cleanly to max 1200px width/height, WebP with JPEG fallback at 0.82 quality).
 * Rejects files exceeding 10MB upfront.
 */
export async function compressImageFile(file: File): Promise<string> {
  if (file.size > MAX_IMAGE_FILE_SIZE_BYTES) {
    throw new Error('Image file is too large (maximum 10MB allowed).');
  }

  if (!file.type.startsWith('image/')) {
    throw new Error('Selected file is not an image.');
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Failed to load image for compression.'));
      img.onload = () => {
        try {
          let { width, height } = img;
          if (width > MAX_IMAGE_DIMENSION_PX || height > MAX_IMAGE_DIMENSION_PX) {
            if (width > height) {
              height = Math.round((height * MAX_IMAGE_DIMENSION_PX) / width);
              width = MAX_IMAGE_DIMENSION_PX;
            } else {
              width = Math.round((width * MAX_IMAGE_DIMENSION_PX) / height);
              height = MAX_IMAGE_DIMENSION_PX;
            }
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(reader.result as string);
            return;
          }

          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, width, height);

          let dataUrl = canvas.toDataURL('image/webp', IMAGE_COMPRESSION_QUALITY);
          if (!dataUrl || !dataUrl.startsWith('data:image/webp')) {
            dataUrl = canvas.toDataURL('image/jpeg', IMAGE_COMPRESSION_QUALITY);
          }
          resolve(dataUrl || (reader.result as string));
        } catch {
          resolve(reader.result as string);
        }
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

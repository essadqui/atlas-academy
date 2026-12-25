/**
 * Turns a picked image file into a small data URL (max 256 px, PNG keeps transparency).
 * Rejects anything that is not a real picture.
 */
export function prepareLogo(file) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type) || file.size > 8 * 1024 * 1024) { reject(new Error('bad_file')); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const max = 256;
        const k = Math.min(1, max / Math.max(img.naturalWidth || max, img.naturalHeight || max));
        const w = Math.max(1, Math.round((img.naturalWidth || max) * k));
        const h = Math.max(1, Math.round((img.naturalHeight || max) * k));
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        let out = c.toDataURL('image/png');
        if (out.length > 150000) out = c.toDataURL('image/webp', 0.85);
        if (out.length > 190000 || !/^data:image\/(png|webp);base64,/.test(out)) reject(new Error('too_big')); else resolve(out);
      } catch { reject(new Error('bad_file')); } finally { URL.revokeObjectURL(url); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad_file')); };
    img.src = url;
  });
}

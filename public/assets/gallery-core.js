export const MAX_PHOTOS = 100;
export const MAX_CATEGORIES = 30;
export const photoSource = id => `/media/gallery/${id}.webp?v=20261209`;
export const photoObjectKey = id => `gallery/${id}.webp`;
export const emptyGallery = () => ({ version: 1, publication: '', photos: [], categories: [] });

export function validateCategories(value = []) {
  if (!Array.isArray(value) || value.length > MAX_CATEGORIES) throw new Error(`Use up to ${MAX_CATEGORIES} photo categories.`);
  const ids = new Set(), names = new Set();
  return value.map(category => {
    if (!category || typeof category.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(category.id) || ids.has(category.id)) throw new Error('Each photo category needs a unique identifier.');
    if (typeof category.name !== 'string' || !category.name.trim() || category.name.trim().length > 60) throw new Error('Use category names of 1–60 characters.');
    const name = category.name.trim(), key = name.toLowerCase();
    if (names.has(key)) throw new Error('Use a different name for each photo category.');
    ids.add(category.id); names.add(key); return { id: category.id, name };
  });
}

export function validateGallery(value, { allowFiles = false } = {}) {
  if (!value || value.version !== 1 || typeof value.publication !== 'string' || value.publication.length > 100 || !Array.isArray(value.photos) || value.photos.length > MAX_PHOTOS) throw new Error(`The gallery supports up to ${MAX_PHOTOS} photos.`);
  const categories = validateCategories(value.categories);
  const categoryIds = new Set(categories.map(category => category.id));
  const ids = new Set();
  const photos = value.photos.map(photo => {
    if (!photo || typeof photo.id !== 'string' || (photo.id && !/^[a-f0-9]{64}$/.test(photo.id)) || (!allowFiles && !photo.id)) throw new Error('Reload the gallery before publishing.');
    if (photo.id && ids.has(photo.id)) throw new Error('Use each photo only once in the gallery.');
    if (photo.id) ids.add(photo.id);
    if (typeof photo.caption !== 'string' || photo.caption.length > 500 || typeof photo.alt !== 'string' || photo.alt.length > 500 || typeof photo.visible !== 'boolean') throw new Error('Use captions and image descriptions of up to 500 characters.');
    if (allowFiles && photo.file !== null && !/^photo-\d{1,3}$/.test(photo.file)) throw new Error('Choose the photos again before publishing.');
    const categoryId = photo.categoryId === undefined ? '' : photo.categoryId;
    if (typeof categoryId !== 'string' || categoryId && !categoryIds.has(categoryId)) throw new Error('Choose a saved category or leave the photo uncategorized.');
    return { id: photo.id, caption: photo.caption.trim(), alt: photo.alt.trim(), visible: photo.visible, categoryId, ...(allowFiles ? { file: photo.file } : {}), ...(photo.id ? { src: photoSource(photo.id), objectKey: photoObjectKey(photo.id) } : {}) };
  });
  return { version: 1, publication: value.publication, photos, categories };
}

/**
 * Pencarian global (murni): modul, proyek, dan item pekerjaan lintas proyek.
 * Kecocokan: semua kata kueri harus muncul (tanpa membedakan huruf besar/aksen); skor lebih tinggi bila
 * kata cocok di awal kata dan bila teksnya pendek.
 */

export function normalizeText(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export const queryTokens = (query) => normalizeText(query).split(' ').filter(Boolean);

const WORD_BREAK = /[\s\-/(),.:;]/;

/** 0 = tidak cocok. */
export function matchScore(text, tokens) {
  if (!tokens.length) return 0;
  const hay = normalizeText(text);
  let total = 0;
  for (const token of tokens) {
    const index = hay.indexOf(token);
    if (index < 0) return 0;
    total += index === 0 ? 4 : WORD_BREAK.test(hay[index - 1]) ? 3 : 1;
  }
  return total + Math.max(0, 2 - hay.length / 80);
}

const textOf = (value) => (typeof value === 'string' ? value : value?.uraian || value?.satuan || String(value ?? ''));

/** Proyek Library yang cocok (nama berbobot ganda; klien & lokasi ikut dicari). */
export function searchProjects(entries, query, limit = 6) {
  const tokens = queryTokens(query);
  if (!tokens.length) return [];
  return (entries || [])
    .map((project) => {
      const byName = matchScore(project.name, tokens) * 2;
      const byAll = matchScore(`${project.name} ${project.client || ''} ${project.location || ''}`, tokens);
      return { project, score: Math.max(byName, byAll) };
    })
    .filter((result) => result.score > 0)
    .sort((a, b) => b.score - a.score || String(a.project.name).localeCompare(String(b.project.name)))
    .slice(0, limit);
}

/**
 * Item pekerjaan lintas proyek.
 * @param {Array<{ projectId, projectName, categories }>} sources  categories = state.categories proyek
 * @param {{ limit?: number, includeEmpty?: boolean }} options  bawaan: hanya item bervolume (template kosong dilewati)
 */
export function searchItems(sources, query, { limit = 30, includeEmpty = false } = {}) {
  const tokens = queryTokens(query);
  if (!tokens.length) return { results: [], total: 0 };
  const found = [];
  for (const source of sources || []) {
    for (const category of source.categories || []) {
      for (const item of category.items || []) {
        const volume = Number(item?.volume) || 0;
        if (!includeEmpty && volume <= 0) continue;
        const uraian = textOf(item.uraian);
        const own = matchScore(`${item.code || ''} ${uraian}`, tokens);
        const score = own > 0 ? own + 1 : matchScore(`${item.code || ''} ${uraian} ${category.name || ''}`, tokens);
        if (score <= 0) continue;
        const harga = Number(item.harga) || 0;
        found.push({
          key: `${source.projectId}/${category.id}/${item.key}`,
          projectId: source.projectId,
          projectName: source.projectName,
          catId: category.id,
          catName: category.name || '',
          itemKey: item.key,
          code: item.code || '',
          uraian,
          satuan: textOf(item.satuan),
          volume,
          harga,
          total: harga * volume,
          score,
        });
      }
    }
  }
  found.sort((a, b) => b.score - a.score || b.total - a.total || a.uraian.localeCompare(b.uraian));
  return { results: found.slice(0, limit), total: found.length };
}

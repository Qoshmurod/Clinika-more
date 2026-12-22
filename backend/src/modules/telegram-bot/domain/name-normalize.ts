/** Uzbek / Russian Cyrillic → Uzbek Latin (lower case input). */
const CYRILLIC_TO_LATIN: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', ғ: "g'", д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', қ: 'q',
  л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ў: "o'", ф: 'f', х: 'x', ҳ: 'x', ц: 's',
  ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

/**
 * Comparable form of a person's name, so that "Qodirov", "Kodirov" and "Қодиров", or "G‘ulomov", "Gulomov" and
 * "Ғуломов" meet: lower case, Cyrillic → Latin, apostrophes / hyphens / spaces dropped, and the letters people swap
 * when spelling Uzbek names in Latin folded together (q→k, h/kh→x outside sh/ch, ts→s, ye→e, iy→i at the end).
 */
export const normalizeName = (value: string): string => {
  const latin = [...value.toLowerCase()].map((c) => CYRILLIC_TO_LATIN[c] ?? c).join('');
  return (
    latin
      .replace(/kh/g, 'x')
      // h ↔ x, but not the h of the sh / ch digraphs ("Is'hoq": the apostrophe still separates s and h here)
      .replace(/(?<![cs])h/g, 'x')
      .replace(/[\s'`´‘’ʻʼ"-]/g, '')
      .replace(/q/g, 'k')
      .replace(/ts/g, 's')
      .replace(/ye/g, 'e')
      .replace(/iy$/g, 'i')
  );
};

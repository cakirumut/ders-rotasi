export interface CleanPlaylistTitlesOptions {
  playlistTitle?: string;
  channel?: string;
}

const SEGMENT_SPLIT_RE = /\s+(?:\||\/|—|–|•|-)\s+/;

const DAY_OR_UNIT_SEGMENT_RE =
  /^(?:(?:\d{1,3}\.?\s*(?:gün|hafta|ders|bölüm|video|part|kısım|ünite|oturum|etap|kamp\s*günü))|(?:(?:gün|hafta|ders|bölüm|video|part|kısım|ünite|ep\.?|episode)\s*#?\d{1,3}))$/i;

const EXAM_OR_YEAR_TAG_RE =
  /^(?:20\d{2}\s+)?(?:tyt|ayt|yks|kpss|dgs|ales|lgs|msü|ydt|ags|meb(?:\s*-?\s*ags)?)(?:\s*20\d{2})?(?:\s+kamp[ıi])?$/i;

const PURE_PART_OR_INDEX_RE =
  /^(?:\d{1,3}|[ivxlcdm]{1,5}|(?:part|bölüm|kısım|ders|gün|soru(?:\s+çözümü)?|konu(?:\s+anlatımı)?|örnekler?|tekrar)\s*#?\d{0,3})$/i;

function normalizeForCompare(text: string): string {
  return text
    .toLocaleLowerCase('tr-TR')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function isSubstantiveTitle(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 2) return false;
  if (PURE_PART_OR_INDEX_RE.test(trimmed)) return false;
  const letters = trimmed.match(/\p{L}/gu);
  return (letters?.length ?? 0) >= 2;
}

/**
 * Strips leading numbering, day/lesson markers (e.g. "1. Gün", "2)", "Ders 3:"),
 * and trailing hashtag/PDF/year noise from a single video title.
 */
export function stripSingleTitleDecorations(
  rawTitle: string,
  options: CleanPlaylistTitlesOptions = {}
): string {
  const original = rawTitle.trim().replace(/\s+/g, ' ');
  if (!original) return rawTitle;

  let current = original;

  // Strip trailing hashtags like "#yks #tyt2026"
  current = current.replace(/(?:\s+#[\p{L}\p{N}_-]+)+\s*$/gu, '').trim();

  // Strip trailing noise tags like "(PDF)", "[2026]", "(Ücretsiz PDF)", "(Canlı)"
  for (let pass = 0; pass < 2; pass++) {
    const strippedTag = current
      .replace(
        /\s*(?:\[|\()\s*(?:(?:ücretsiz\s+)?pdf(?:\s+not)?|20\d{2}|canlı(?:\s+yayın)?|güncel|yeni\s+müfredat|full\s+tekrar)\s*(?:\]|\))\s*$/iu,
        ''
      )
      .trim();
    if (strippedTag && isSubstantiveTitle(strippedTag)) {
      current = strippedTag;
    } else {
      break;
    }
  }

  // Strip stacked leading prefixes (e.g. "[1. Gün] 2) Ders 3: ...")
  for (let pass = 0; pass < 4; pass++) {
    const before = current;
    current = current
      // Leading bracketed tag: "[1. Gün] ", "[TYT 2026] ", "(1. Ders) "
      .replace(/^\s*(?:\[[^\]]{1,32}\]|\([^)]{1,24}\))\s*(?:[:|\-–—/•]\s*)?/, '')
      // Numbered day/lesson prefix: "1. Gün | ", "15. GÜN - ", "3. Bölüm: "
      .replace(
        /^\s*\d{1,3}\.?\s*(?:gün|hafta|ders|bölüm|video|part|kısım|ünite|oturum|etap)\b\s*(?:[:|\-–—/•.)]+\s*|\s+)/iu,
        ''
      )
      // Word-first day/lesson prefix: "Ders 3: ", "Bölüm 12 - ", "Video 4 | "
      .replace(
        /^\s*(?:gün|hafta|ders|bölüm|video|part|kısım|ünite|ep\.?|episode)\s*#?\d{1,3}\b\s*(?:[:|\-–—/•.)]+\s*|\s+)/iu,
        ''
      )
      // Plain leading numbering: "01. ", "2) ", "#4 ", "12 - ", "3 | "
      .replace(/^\s*(?:#\s*)?\d{1,3}\s*(?:[.)]|[:|\-–—/•])\s+/, '')
      .replace(/^\s*#\d{1,3}\s+/, '')
      .trim();

    if (current === before || !current) {
      if (!current) current = before;
      break;
    }
  }

  // Split by common delimiters and drop obvious channel/playlist/day/exam wrapper segments
  const channelNorm = options.channel ? normalizeForCompare(options.channel) : '';
  const playlistNorm = options.playlistTitle ? normalizeForCompare(options.playlistTitle) : '';

  const segments = current
    .split(SEGMENT_SPLIT_RE)
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length > 1) {
    const isWrapperSegment = (seg: string): boolean => {
      if (DAY_OR_UNIT_SEGMENT_RE.test(seg)) return true;
      if (EXAM_OR_YEAR_TAG_RE.test(seg)) return true;
      const segNorm = normalizeForCompare(seg);
      if (!segNorm) return true;
      if (channelNorm && segNorm === channelNorm) return true;
      if (playlistNorm && segNorm === playlistNorm) return true;
      return false;
    };

    let start = 0;
    let end = segments.length;

    while (start < end - 1 && isWrapperSegment(segments[start])) {
      const candidate = segments.slice(start + 1, end).join(' - ');
      if (!isSubstantiveTitle(candidate)) break;
      start++;
    }

    while (end - 1 > start && isWrapperSegment(segments[end - 1])) {
      const candidate = segments.slice(start, end - 1).join(' - ');
      if (!isSubstantiveTitle(candidate)) break;
      end--;
    }

    current = segments.slice(start, end).join(' - ').trim();
  }

  // Re-run prefix strip once in case removing a leading wrapper exposed a prefix like "1. Gün"
  const afterWrapperStrip = current
    .replace(
      /^\s*\d{1,3}\.?\s*(?:gün|hafta|ders|bölüm|video|part|kısım|ünite)\b\s*(?:[:|\-–—/•.)]+\s*|\s+)/iu,
      ''
    )
    .replace(/^\s*\d{1,3}\s*(?:[.)]|[:|\-–—/•])\s+/, '')
    .trim();

  if (isSubstantiveTitle(afterWrapperStrip)) {
    current = afterWrapperStrip;
  }

  return isSubstantiveTitle(current) ? current : original;
}

/**
 * Cleans an entire playlist's video titles so only the core topic name remains,
 * stripping leading numbering, day labels, and repeated course/instructor segments
 * across the playlist while safely preserving part labels (e.g. "Fonksiyonlar - 1").
 */
export function cleanPlaylistVideoTitles(
  rawTitles: string[],
  options: CleanPlaylistTitlesOptions = {}
): string[] {
  if (rawTitles.length === 0) return [];

  const firstPass = rawTitles.map((title) => stripSingleTitleDecorations(title, options));
  if (firstPass.length < 2) {
    return firstPass;
  }

  const segmented = firstPass.map((title) =>
    title
      .split(SEGMENT_SPLIT_RE)
      .map((s) => s.trim())
      .filter(Boolean)
  );

  // Require high consistency across multi-segment items so 2-part subtopics aren't treated as course wrappers
  const minTrailingRepeatCount = Math.max(2, Math.ceil(segmented.length * 0.75));
  const minLeadingRepeatCount = Math.max(2, Math.ceil(segmented.length * 0.8));

  // 1. Iteratively peel constant trailing segments first (e.g. "... - Öznur SAAT YILDIRIM" or "... | 2026 TYT Matematik")
  for (let pass = 0; pass < 3; pass++) {
    const multiSegs = segmented.filter((parts) => parts.length > 1);
    if (multiSegs.length < minTrailingRepeatCount) break;

    const counts = new Map<string, number>();
    for (const parts of multiSegs) {
      const key = normalizeForCompare(parts[parts.length - 1]);
      if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
    }

    let topKey = '';
    let topCount = 0;
    for (const [key, count] of counts.entries()) {
      if (count > topCount) {
        topKey = key;
        topCount = count;
      }
    }

    if (!topKey || topCount < minTrailingRepeatCount) break;

    let validStripCount = 0;
    let invalidStripCount = 0;
    for (const parts of segmented) {
      if (parts.length > 1 && normalizeForCompare(parts[parts.length - 1]) === topKey) {
        const remainder = parts.slice(0, -1).join(' - ');
        if (isSubstantiveTitle(remainder)) {
          validStripCount++;
        } else {
          invalidStripCount++;
        }
      }
    }

    if (validStripCount < minTrailingRepeatCount || invalidStripCount > 0) break;

    for (let i = 0; i < segmented.length; i++) {
      const parts = segmented[i];
      if (parts.length > 1 && normalizeForCompare(parts[parts.length - 1]) === topKey) {
        segmented[i] = parts.slice(0, -1);
      }
    }
  }

  // 2. Iteratively peel constant leading segments (e.g. "MEB - AGS Sözel Yetenek - ...")
  for (let pass = 0; pass < 3; pass++) {
    const multiSegs = segmented.filter((parts) => parts.length > 1);
    if (multiSegs.length < minLeadingRepeatCount) break;

    const counts = new Map<string, number>();
    for (const parts of multiSegs) {
      const key = normalizeForCompare(parts[0]);
      if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
    }

    let topKey = '';
    let topCount = 0;
    for (const [key, count] of counts.entries()) {
      if (count > topCount) {
        topKey = key;
        topCount = count;
      }
    }

    if (!topKey || topCount < minLeadingRepeatCount) break;

    // Ensure stripping this leading segment leaves substantive topics (not just "1", "2", "Part 1")
    let validStripCount = 0;
    let invalidStripCount = 0;
    for (const parts of segmented) {
      if (parts.length > 1 && normalizeForCompare(parts[0]) === topKey) {
        const remainder = parts.slice(1).join(' - ');
        if (isSubstantiveTitle(remainder)) {
          validStripCount++;
        } else {
          invalidStripCount++;
        }
      }
    }

    if (validStripCount < minLeadingRepeatCount || invalidStripCount > 0) break;

    for (let i = 0; i < segmented.length; i++) {
      if (segmented[i].length > 1 && normalizeForCompare(segmented[i][0]) === topKey) {
        segmented[i] = segmented[i].slice(1);
      }
    }
  }

  return segmented.map((parts, idx) => {
    const joined = parts.join(' - ').trim();
    const cleaned = stripSingleTitleDecorations(joined, options);
    return isSubstantiveTitle(cleaned) ? cleaned : firstPass[idx] || rawTitles[idx];
  });
}

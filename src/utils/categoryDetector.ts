function findMatchingCategory(
  availableCategories: string[],
  keywords: string[]
): string | null {
  for (const cat of availableCategories) {
    const lower = cat.toLocaleLowerCase('tr-TR');
    if (keywords.some((kw) => lower.includes(kw))) {
      return cat;
    }
  }
  return null;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsKeyword(haystack: string, keyword: string): boolean {
  if (keyword.length <= 3 && !keyword.includes(' ')) {
    const re = new RegExp(`(^|[^a-zçğıöşü0-9])${escapeRegExp(keyword)}($|[^a-zçğıöşü0-9])`, 'i');
    return re.test(haystack);
  }
  return haystack.includes(keyword);
}

export function detectCourseCategory(
  title: string,
  channel?: string,
  availableCategories: string[] = [],
  sampleVideoTitles: string[] = []
): string {
  const combined = [title, channel || '', ...sampleVideoTitles.slice(0, 6)]
    .join(' ')
    .toLocaleLowerCase('tr-TR');

  // 1. Check direct matches against user's existing categories (excluding "Genel"), longest first
  const specificCategories = [...availableCategories]
    .filter((c) => c.trim().length >= 2 && c.toLocaleLowerCase('tr-TR') !== 'genel')
    .sort((a, b) => b.length - a.length);

  for (const cat of specificCategories) {
    const lowerCat = cat.toLocaleLowerCase('tr-TR').trim();
    if (containsKeyword(combined, lowerCat)) {
      return cat;
    }
  }

  // 2. Domain keyword classification (Turkish + English courses)
  const mathKeywords = [
    'matematik',
    'geometri',
    'kalkülüs',
    'calculus',
    'türev',
    'integral',
    'trigonometri',
    'polinom',
    'logaritma',
    'olasılık',
    'permütasyon',
    'kombinasyon',
    'cebir',
    'algebra',
    'sayılar',
    'problemler',
    'tyt mat',
    'ayt mat',
    'kpss mat',
    'dgs mat',
    'ales mat',
    'mat',
  ];
  if (mathKeywords.some((kw) => containsKeyword(combined, kw))) {
    return findMatchingCategory(availableCategories, ['matematik']) || 'Matematik';
  }

  const softwareKeywords = [
    'yazılım',
    'yazilim',
    'programlama',
    'kodlama',
    'kod',
    'react',
    'typescript',
    'javascript',
    'python',
    'java',
    'c#',
    'c++',
    'next.js',
    'nextjs',
    'node.js',
    'nodejs',
    'html',
    'css',
    'tailwind',
    'frontend',
    'backend',
    'fullstack',
    'flutter',
    'dart',
    'kotlin',
    'swift',
    'sql',
    'algoritma',
    'veri yapıları',
    'docker',
    'git',
    'software',
    'coding',
    'developer',
    'web geliştirme',
    'web development',
  ];
  if (softwareKeywords.some((kw) => containsKeyword(combined, kw))) {
    return findMatchingCategory(availableCategories, ['yazılım', 'yazilim', 'kod']) || 'Yazılım';
  }

  const scienceKeywords = [
    'fizik',
    'kimya',
    'biyoloji',
    'fen bilimleri',
    'fen bilgisi',
    'science',
    'physics',
    'chemistry',
    'biology',
    'mekanik',
    'termodinamik',
    'organik',
    'genetik',
    'optik',
  ];
  if (scienceKeywords.some((kw) => containsKeyword(combined, kw))) {
    return (
      findMatchingCategory(availableCategories, ['fen', 'fizik', 'kimya', 'biyoloji']) ||
      'Fen Bilimleri'
    );
  }

  const languageKeywords = [
    'ingilizce',
    'english',
    'yabancı dil',
    'yds',
    'yökdil',
    'yokdil',
    'toefl',
    'ielts',
    'grammar',
    'vocabulary',
    'speaking',
    'fransızca',
    'almanca',
    'ispanyolca',
    'italyanca',
    'arapça',
    'rusça',
    'japonca',
    'korece',
    'dil',
  ];
  if (languageKeywords.some((kw) => containsKeyword(combined, kw))) {
    return (
      findMatchingCategory(availableCategories, ['dil', 'ingilizce']) || 'Yabancı Dil'
    );
  }

  const humanitiesKeywords = [
    'tarih',
    'edebiyat',
    'türkçe',
    'turkce',
    'dil bilgisi',
    'paragraf',
    'coğrafya',
    'cografya',
    'felsefe',
    'din kültürü',
    'vatandaşlık',
    'inkılap',
    'osmanlı',
    'kpss',
  ];
  if (humanitiesKeywords.some((kw) => containsKeyword(combined, kw))) {
    return (
      findMatchingCategory(availableCategories, ['tarih', 'edebiyat', 'türkçe']) ||
      'Tarih / Edebiyat'
    );
  }

  // 3. Safe fallback to Genel (never default to Matematik)
  return (
    availableCategories.find((c) => c.toLocaleLowerCase('tr-TR') === 'genel') ||
    availableCategories[availableCategories.length - 1] ||
    'Genel'
  );
}

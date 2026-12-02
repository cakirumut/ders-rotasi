export function detectCourseCategory(
  title: string,
  channel?: string,
  availableCategories: string[] = []
): string {
  const combined = `${title} ${channel || ''}`.toLocaleLowerCase('tr-TR');

  if (
    combined.includes('matematik') ||
    combined.includes('geometri') ||
    combined.includes('kalkülüs') ||
    combined.includes('mat') ||
    combined.includes('tyt mat') ||
    combined.includes('ayt mat')
  ) {
    return availableCategories.find((c) => c.toLocaleLowerCase('tr-TR').includes('matematik')) || 'Matematik';
  }

  if (
    combined.includes('yazılım') ||
    combined.includes('kod') ||
    combined.includes('react') ||
    combined.includes('typescript') ||
    combined.includes('javascript') ||
    combined.includes('python') ||
    combined.includes('frontend') ||
    combined.includes('backend') ||
    combined.includes('web') ||
    combined.includes('flutter') ||
    combined.includes('sql') ||
    combined.includes('programlama') ||
    combined.includes('yazilim')
  ) {
    return availableCategories.find((c) => c.toLocaleLowerCase('tr-TR').includes('yazılım') || c.toLocaleLowerCase('tr-TR').includes('yazilim')) || 'Yazılım';
  }

  if (
    combined.includes('fizik') ||
    combined.includes('kimya') ||
    combined.includes('biyoloji') ||
    combined.includes('fen') ||
    combined.includes('science')
  ) {
    return availableCategories.find((c) => c.toLocaleLowerCase('tr-TR').includes('fen') || c.toLocaleLowerCase('tr-TR').includes('fizik')) || 'Fen Bilimleri';
  }

  if (
    combined.includes('ingilizce') ||
    combined.includes('english') ||
    combined.includes('dil') ||
    combined.includes('yds') ||
    combined.includes('toefl') ||
    combined.includes('ielts') ||
    combined.includes('fransızca') ||
    combined.includes('almanca')
  ) {
    return availableCategories.find((c) => c.toLocaleLowerCase('tr-TR').includes('dil') || c.toLocaleLowerCase('tr-TR').includes('ingilizce')) || 'Yabancı Dil';
  }

  if (
    combined.includes('tarih') ||
    combined.includes('edebiyat') ||
    combined.includes('türkçe') ||
    combined.includes('coğrafya') ||
    combined.includes('kpss') ||
    combined.includes('felsefe')
  ) {
    return availableCategories.find((c) => c.toLocaleLowerCase('tr-TR').includes('tarih') || c.toLocaleLowerCase('tr-TR').includes('edebiyat')) || 'Tarih / Edebiyat';
  }

  return availableCategories[0] || 'Genel';
}

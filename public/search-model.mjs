const normalize = value => String(value ?? '').normalize('NFKC').toLocaleLowerCase().replace(/\s+/gu, ' ').trim();
export function searchItems(items, query, { type = '', includeArchived = false, limit = 100 } = {}) {
  const words = normalize(query).slice(0, 200).split(' ').filter(Boolean);
  if (!words.length) return { results: [], total: 0, limit };
  const projects = new Map(items.filter(item => item.type === 'P' && !item.deleted).map(item => [item.id, item.title]));
  const matches = [];
  for (const item of items) {
    if (item.deleted || (!includeArchived && item.archived) || (type && item.type !== type)) continue;
    const projectTitle = projects.get(item.parentId) || '';
    const fields = [['項目', item.title], ['筆記', item.notes], ['下一步', item.next], ['逐字稿', item.transcript], ['上級專案', projectTitle], ['日期', [item.date, item.dueDate].filter(Boolean).join(' ')]];
    const text = fields.map(([, value]) => normalize(value)).join(' ');
    if (!words.every(word => text.includes(word))) continue;
    const field = fields.find(([, value]) => words.some(word => normalize(value).includes(word)));
    const source = String(field?.[1] ?? '').normalize('NFKC').replace(/\s+/gu, ' ').trim();
    const position = Math.max(0, Math.min(...words.map(word => normalize(source).indexOf(word)).filter(index => index >= 0)));
    const start = Math.max(0, (Number.isFinite(position) ? position : 0) - 30);
    const snippet = (start ? '…' : '') + source.slice(start, start + 150) + (source.length > start + 150 ? '…' : '');
    matches.push({ id: item.id, type: item.type, title: item.title, status: item.status, archived: Boolean(item.archived),
      parentId: item.parentId || '', projectTitle, date: item.date || '', dueDate: item.dueDate || '',
      matchField: field?.[0] || '', snippet, score: words.every(word => normalize(item.title).includes(word)) ? 1 : 0,
      updated: item.updated || item.created || '' });
  }
  matches.sort((a, b) => b.score - a.score || b.updated.localeCompare(a.updated) || a.id.localeCompare(b.id));
  return { results: matches.slice(0, limit).map(({ score, updated, ...result }) => result), total: matches.length, limit };
}

const MAX_QUERY_LENGTH = 100;

export function normalizeTalkSearch(value = '') {
  return value.replace(/\s+/gu, ' ').trim().slice(0, MAX_QUERY_LENGTH).trimEnd();
}

// PostgreSQL receives literal terms, and PostgREST receives quoted filter values.
function matchValue(term) {
  const literal = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return '"' + literal.replace(/[\\"]/g, '\\$&') + '"';
}

export function applyTalkSearch(request, query, columns = ['title', 'body']) {
  if (!query) return request;
  const matches = query.split(' ').map((term) => {
    const value = matchValue(term);
    return columns.map((column) => `${column}.imatch.${value}`).join(',');
  });
  if (matches.length === 1) return request.or(matches[0]);
  return request.or(`and(${matches.map((match) => `or(${match})`).join(',')})`);
}

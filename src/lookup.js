export const STATUS = {
  live: { short: 'YES', label: 'Live', line: 'Works in published games.' },
  studio: { short: 'NOT YET', label: 'Studio only', line: 'Works in Studio, not in published games.' },
  early: { short: 'NOT YET', label: 'Early access', line: 'Only for people let into the program.' },
};

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Every API name a feature is known by. */
export function namesOf(f) {
  const d = f.detect ?? {};
  return [f.name, f.id, ...(f.apis ?? []), ...(d.classes ?? []), ...(d.enums ?? []).flatMap((e) => [e, `Enum.${e}`]), ...(d.props ?? []).map((p) => `${p.class}.${p.name}`), ...(d.members ?? []).flatMap((m) => [m.name, ...(m.on ?? []).map((c) => `${c}.${m.name}`)])];
}

/** Find features by name, API or plain words. Best match first. */
export function lookup(query, features) {
  const q = norm(query);
  if (!q) return [];
  const words = query.toLowerCase().split(/\W+/).filter((w) => w.length > 1);
  return features
    .map((f) => {
      const names = namesOf(f).map(norm);
      let score = 0;
      if (names.includes(q)) score = 100;
      else if (names.some((n) => n.startsWith(q))) score = 60;
      else if (names.some((n) => n.includes(q))) score = 40;
      else {
        const all = `${f.name} ${f.summary} ${f.area} ${namesOf(f).join(' ')}`.toLowerCase();
        if (words.length && words.every((w) => all.includes(w))) score = 20;
      }
      return { f, score };
    })
    .filter((x) => x.score)
    .sort((a, b) => b.score - a.score || b.f.since.localeCompare(a.f.since))
    .map((x) => x.f);
}

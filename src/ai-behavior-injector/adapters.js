const RELIABILITY_LABELS = {
  official_system: {
    short: 'Systeme officiel',
    detail: 'Contexte transmis via un vrai system prompt officiel.',
  },
  best_effort_request: {
    short: 'Reseau (indicatif)',
    detail:
      'Contexte ajoute dans la requete reseau avant envoi (non garanti cote serveur).',
  },
  best_effort_dom: {
    short: 'Chat (indicatif)',
    detail:
      'Consigne courte ajoutee dans la fenetre de chat a l\'envoi (priorite non garantie).',
  },
  unsupported: {
    short: 'Non supporte',
    detail:
      'Cette plateforme ne permet pas de transmettre le contexte de maniere fiable.',
  },
};

function getReliabilityMeta(level, localizedReliability) {
  const source = localizedReliability || RELIABILITY_LABELS;
  return source[level] || source.unsupported || RELIABILITY_LABELS.unsupported;
}

function matchAdapter(rawUrl, aiSitesConfig, localizedReliability) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  const site = (aiSitesConfig.sites || []).find((entry) => {
    const hostMatch = (entry.hosts || []).some(
      (h) => host === h || host.endsWith('.' + h)
    );
    if (!hostMatch) return false;

    if (Array.isArray(entry.pathPrefixes) && entry.pathPrefixes.length > 0) {
      const pathMatch = entry.pathPrefixes.some((prefix) =>
        parsed.pathname.startsWith(prefix)
      );
      if (!pathMatch) return false;
    }

    if (entry.queryParam && entry.queryParam.key) {
      if (
        parsed.searchParams.get(entry.queryParam.key) !==
        entry.queryParam.value
      ) {
        return false;
      }
    }

    return true;
  });

  if (!site) return null;

  const reliability = site.reliability || 'unsupported';
  return {
    ...site,
    reliability,
    reliabilityMeta: getReliabilityMeta(reliability, localizedReliability),
  };
}

module.exports = {
  RELIABILITY_LABELS,
  getReliabilityMeta,
  matchAdapter,
};

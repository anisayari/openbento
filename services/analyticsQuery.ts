import { validSiteId } from './analytics';

export const EVENT_LIMIT = 10_000;

// Never fall back to a query over all sites when the active id is missing or malformed.
export const analyticsQuery = (siteId: unknown, days: unknown = 30): string | null => {
  if (!validSiteId(siteId) || typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > 365) {
    return null;
  }
  return `SELECT row_to_json(e) FROM public.openbento_analytics_events AS e
    WHERE site_id = '${siteId}' AND created_at > NOW() - INTERVAL '${days} days'
    ORDER BY created_at DESC, id DESC LIMIT ${EVENT_LIMIT + 1}`;
};

// psql returns one JSON object per line. This preserves nulls and booleans,
// and is independent of column order, embedded pipes and multiline titles.
export const parseAnalyticsRows = (output: string) => {
  const lines = output.split(/\r?\n/).filter(line => line.trim());
  const events = lines.slice(0, EVENT_LIMIT).map(line => JSON.parse(line));
  return { events, count: events.length, truncated: lines.length > EVENT_LIMIT };
};

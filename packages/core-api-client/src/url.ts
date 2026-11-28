/** Query string values; `undefined` leaves the parameter out. */
export type QueryParams = Readonly<Record<string, string | number | boolean | undefined>>;

/** Joins an API base URL and a path with exactly one slash between them. */
export const joinUrl = (baseUrl: string, path: string): string =>
  `${baseUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;

/** Appends percent-encoded query parameters to a URL that has none yet. */
export const withQuery = (url: string, query: QueryParams = {}): string => {
  const pairs = Object.entries(query).flatMap(([name, value]) =>
    value === undefined ? [] : [`${encodeURIComponent(name)}=${encodeURIComponent(value)}`],
  );
  return pairs.length > 0 ? `${url}?${pairs.join('&')}` : url;
};

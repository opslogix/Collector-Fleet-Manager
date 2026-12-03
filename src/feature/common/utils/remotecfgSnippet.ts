export interface RemotecfgSnippetOptions {
  url: string;
  collectorId?: string;
  attributes?: Record<string, string>;
  pollFrequency?: string;
}

/** The Alloy `remotecfg` block that connects a collector to this Fleet Management server. */
export function remotecfgSnippet({ url, collectorId, attributes = {}, pollFrequency = '1m' }: RemotecfgSnippetOptions) {
  const attrs = Object.entries(attributes)
    .map(([k, v]) => `"${k}" = "${v}"`)
    .join(', ');
  return `remotecfg {
\turl            = "${url}"
\tid             = ${collectorId ? `"${collectorId}"` : 'constants.hostname'}
\tattributes     = {${attrs}}
\tpoll_frequency = "${pollFrequency}"

\tauthorization {
\t\ttype        = "Bearer"
\t\tcredentials = sys.env("FLEET_API_TOKEN")
\t}
}`;
}

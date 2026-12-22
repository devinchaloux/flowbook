/** Web links on steps: a record, a workflow or a document that the step is about. */

/** A full http or https address, tidied up; null for anything else. */
export function webLink(text: string): string | null {
  const url = text.trim();
  return /^https?:\/\/\S+$/i.test(url) && url.length <= 2000 && URL.canParse(url) ? url : null;
}

/** What to call a link: "HubSpot" for a HubSpot page, otherwise the site's address. */
export function webLinkName(url: string): string {
  const host = new URL(url).hostname.replace(/^www\./, '');
  return /(^|\.)hubspot\.com$/.test(host) ? 'HubSpot' : host;
}

import { describe, expect, it } from 'vitest';
import { FlowNode } from '../format/schema';
import { webLink, webLinkName } from './webLink';

describe('web links on steps', () => {
  it('takes only full web addresses', () => {
    expect(webLink(' https://app.hubspot.com/workflows/1 ')).toBe(
      'https://app.hubspot.com/workflows/1',
    );
    for (const text of ['app.hubspot.com', 'javascript:alert(1)', 'https://a.co and more', ''])
      expect(webLink(text)).toBeNull();
  });

  it('names HubSpot pages, and other sites by their address', () => {
    expect(webLinkName('https://app-eu1.hubspot.com/x')).toBe('HubSpot');
    expect(webLinkName('https://www.example.com/x')).toBe('example.com');
    expect(webLinkName('https://nothubspot.com')).toBe('nothubspot.com');
  });

  it('refuses a script address in a file', () => {
    const step = { id: 'a', type: 'process', label: '', position: { x: 0, y: 0 } };
    expect(FlowNode.safeParse({ ...step, url: 'https://example.com' }).success).toBe(true);
    expect(FlowNode.safeParse({ ...step, url: 'javascript:alert(1)' }).success).toBe(false);
  });
});

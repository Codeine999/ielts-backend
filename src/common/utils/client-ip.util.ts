import { isIPv4, isIPv6 } from 'node:net';

export interface ClientIpContext {
  request: Request;
  headers: Record<string, string | undefined>;
  server?: { requestIP(request: Request): { address: string } | null } | null;
}

/**
 * The key an address is counted under. An IPv6 user is given a whole /64 and can move
 * around inside it freely, so the network is counted rather than the single address.
 */
export function toIpKey(address: string): string | null {
  const bare = address.trim().split('%')[0]!.toLowerCase();
  const ip = bare.startsWith('::ffff:') && isIPv4(bare.slice(7)) ? bare.slice(7) : bare;
  if (isIPv4(ip)) return ip;
  if (!isIPv6(ip)) return null;

  const [head = '', tail] = ip.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? [] : Array<string>(8 - left.length - right.length).fill('0');
  const network = [...left, ...zeros, ...right].slice(0, 4).map((h) => parseInt(h, 16).toString(16));
  return `${network.join(':')}::/64`;
}

/**
 * The caller's address. X-Forwarded-For is written by the client first and then added to
 * by each proxy, so only the entries our own proxies added (the last ones) can be trusted.
 */
export function resolveClientIp(ctx: ClientIpContext, trustedProxyHops: number): string {
  if (trustedProxyHops > 0) {
    const chain = ctx.headers['x-forwarded-for']?.split(',') ?? [];
    const forwarded = toIpKey(chain.at(-trustedProxyHops) ?? '');
    if (forwarded) return forwarded;
  }
  // Callers whose address cannot be read share one bucket rather than going uncounted.
  return toIpKey(ctx.server?.requestIP(ctx.request)?.address ?? '') ?? 'unknown';
}

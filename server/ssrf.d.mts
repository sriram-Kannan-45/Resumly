export function isPrivateOrReservedIp(rawIp: string): boolean;
export function validateTargetUrl(
  rawUrl: string,
  options?: {
    allowPrivate?: boolean;
    lookupFn?: (host: string) => Promise<{ address: string; family: number }[]>;
  }
): Promise<URL>;

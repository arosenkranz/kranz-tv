/** Small string store shared by every server instance. */
export interface TokenStore {
  get: (key: string) => Promise<string | null>
  put: (key: string, value: string, ttlSeconds: number) => Promise<void>
}

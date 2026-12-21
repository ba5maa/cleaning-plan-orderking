export type ErrorKind = 'network' | 'timeout' | 'client' | 'http';

export class ApiError extends Error {
  constructor(
    public readonly status: number, // 0 = the request never got an HTTP answer
    message: string,
    public readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
  /**
   * network / timeout: the server was not reached - retry later, say nothing is wrong with the item.
   * client: the request could not even be built (bad file, bad form) - retrying will not help.
   */
  get kind(): ErrorKind {
    if (this.status !== 0) return 'http';
    return this.code === 'timeout' ? 'timeout' : this.code === 'client' ? 'client' : 'network';
  }
  get isNetwork(): boolean {
    return this.kind === 'network' || this.kind === 'timeout';
  }
}

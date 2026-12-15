/**
 * Password/PIN hashing boundary. Implementations live in infrastructure so the
 * core never depends on WebCrypto, Node crypto or a specific algorithm.
 */
export interface PinHasher {
  hash(pin: string): Promise<string>;
  verify(pin: string, storedHash: string): Promise<boolean>;
}

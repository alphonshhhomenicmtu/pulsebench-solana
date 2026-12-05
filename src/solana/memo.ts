/**
 * Solana Devnet attestation of a research digest via the SPL Memo program.
 *
 * Publishing the digest in a memo gives a brief an independent timestamp:
 * anyone can open the transaction on an explorer, read the memo, and check it
 * against `sha256(canonicalJson(snapshot))` of the exported JSON. Nothing is
 * signed or sent without an explicit click in the user's own wallet.
 */

export const MEMO_PROGRAM_ID = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';
export const DEVNET_RPC = 'https://api.devnet.solana.com';
export const MEMO_PREFIX = 'pulsebench:v1';
/** Conservative cap; the memo program allows more but a short memo keeps the tx small. */
export const MAX_MEMO_BYTES = 256;

export function buildMemo(digest: string, capturedAt: string): string {
  if (!/^[0-9a-f]{64}$/.test(digest)) throw new Error('digest must be 64 lowercase hex characters');
  const t = Date.parse(capturedAt);
  if (Number.isNaN(t)) throw new Error('capturedAt must be an ISO timestamp');
  const memo = `${MEMO_PREFIX}:sha256=${digest}:t=${new Date(t).toISOString()}`;
  if (new TextEncoder().encode(memo).length > MAX_MEMO_BYTES) throw new Error('memo too long');
  return memo;
}

export interface ParsedMemo {
  digest: string;
  capturedAt: string;
}

export function parseMemo(memo: string): ParsedMemo | null {
  const m = /^pulsebench:v1:sha256=([0-9a-f]{64}):t=(\S+)$/.exec(memo.trim());
  if (!m || Number.isNaN(Date.parse(m[2]!))) return null;
  return { digest: m[1]!, capturedAt: m[2]! };
}

export function explorerTxUrl(signature: string, cluster: 'devnet' | 'mainnet-beta' = 'devnet'): string {
  const base = `https://explorer.solana.com/tx/${encodeURIComponent(signature)}`;
  return cluster === 'mainnet-beta' ? base : `${base}?cluster=${cluster}`;
}

/** Base58 alphabet check, used to sanity check wallet public keys before display. */
export function isBase58Address(s: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
}

interface InjectedWallet {
  publicKey?: { toString(): string } | null;
  isPhantom?: boolean;
  isSolflare?: boolean;
  connect(): Promise<unknown>;
  signAndSendTransaction?(tx: unknown): Promise<{ signature: string } | string>;
  signTransaction?(tx: unknown): Promise<{ serialize(): Uint8Array }>;
}

export function detectWallet(w: unknown = globalThis): { name: 'Phantom' | 'Solflare'; wallet: InjectedWallet } | null {
  const g = w as { phantom?: { solana?: InjectedWallet }; solflare?: InjectedWallet; solana?: InjectedWallet };
  if (g.phantom?.solana?.isPhantom) return { name: 'Phantom', wallet: g.phantom.solana };
  if (g.solflare?.isSolflare) return { name: 'Solflare', wallet: g.solflare };
  if (g.solana?.isPhantom) return { name: 'Phantom', wallet: g.solana };
  return null;
}

/**
 * Connects the injected wallet, builds a memo-only Devnet transaction and asks
 * the wallet to sign it. web3.js is loaded lazily so the observatory itself
 * stays light for readers who never attest anything.
 */
export async function attestOnDevnet(digest: string, capturedAt: string): Promise<{ signature: string; wallet: string; memo: string }> {
  const found = detectWallet();
  if (!found) throw new Error('No Phantom or Solflare wallet found in this browser');
  const memo = buildMemo(digest, capturedAt);
  const { Buffer } = await import('buffer');
  (globalThis as { Buffer?: unknown }).Buffer ??= Buffer;
  const web3 = await import('@solana/web3.js');
  await found.wallet.connect();
  const pk = found.wallet.publicKey;
  if (!pk) throw new Error('Wallet did not return a public key');
  const owner = new web3.PublicKey(pk.toString());
  const conn = new web3.Connection(DEVNET_RPC, 'confirmed');
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash();
  const tx = new web3.Transaction({ feePayer: owner, blockhash, lastValidBlockHeight }).add(
    new web3.TransactionInstruction({
      programId: new web3.PublicKey(MEMO_PROGRAM_ID),
      keys: [{ pubkey: owner, isSigner: true, isWritable: false }],
      data: Buffer.from(memo, 'utf8'),
    }),
  );
  let signature: string;
  if (found.wallet.signTransaction) {
    const signed = await found.wallet.signTransaction(tx);
    signature = await conn.sendRawTransaction(signed.serialize());
  } else if (found.wallet.signAndSendTransaction) {
    const res = await found.wallet.signAndSendTransaction(tx);
    signature = typeof res === 'string' ? res : res.signature;
  } else {
    throw new Error('Wallet cannot sign transactions');
  }
  await conn.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, 'confirmed');
  return { signature, wallet: owner.toBase58(), memo };
}

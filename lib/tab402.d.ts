import type { Keypair } from '@stellar/stellar-sdk';

export const STROOPS_PER_USD: bigint;

export interface Tab402Voucher {
  tabId: number;
  spentStroops: string;
  nonce: number;
  payerPubKeyHex: string;
  signatureHex: string;
  digestHex: string;
}

export interface TabRecord {
  tabId: number;
  payerPubKeyHex: string;
  depositStroops: string;
  spentStroops: string;
  nonce: number;
  status: 'open' | 'closed' | 'refunded';
  latestVoucher?: Tab402Voucher | null;
}

export interface VerifyTab402Result {
  ok: boolean;
  status: 200 | 402;
  code?: string;
  error?: string;
  headers?: Record<string, string>;
  verifyMs?: number;
  tabId?: number;
  nonce?: number;
  spentStroops?: string;
  remainingStroops?: string;
}

export function voucherDigest(params: {
  payerPubKey: Buffer | string;
  tabId: number | bigint;
  spentStroops: number | bigint | string;
  nonce: number | bigint;
}): Buffer;

export function signVoucher(params: {
  keypair: Keypair;
  tabId: number | bigint;
  spentStroops: number | bigint | string;
  nonce: number | bigint;
}): Tab402Voucher;

export function verifyVoucher(params: {
  payerPubKeyHex: string;
  tabId: number | bigint;
  spentStroops: number | bigint | string;
  nonce: number | bigint;
  signatureHex: string;
}): boolean;

export function encodeMuxedContractId(contractId: string, tabId: number | bigint): string;

export function verifyTab402Request(params: {
  headerValue: string | Tab402Voucher | undefined;
  priceStroops: number | bigint | string;
  tabStore: Map<number, TabRecord>;
  contractId?: string;
}): VerifyTab402Result;

export interface Tab402ClientState {
  tabId: number;
  depositStroops: string;
  spentStroops: string;
  remainingStroops: string;
  nonce: number;
  latestVoucher: Tab402Voucher | null;
}

export interface Tab402Fetch {
  (input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
  getState(): Tab402ClientState;
}

export function createTab402Fetch(params: {
  keypair: Keypair;
  tabId: number;
  depositStroops: number | bigint | string;
  initialSpentStroops?: number | bigint | string;
  initialNonce?: number;
  fetchImpl?: typeof fetch;
}): Tab402Fetch;

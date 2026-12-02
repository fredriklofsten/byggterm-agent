// Onchain data for Base and Ethereum via public RPC: wallet balances, token info, ENS and recent
// ERC-20 transfers. Facts only (no trading signals or advice).

import { createPublicClient, http, fallback, erc20Abi, isAddress, getAddress, formatUnits, parseAbiItem } from "viem";
import { base, mainnet } from "viem/chains";
import { normalize } from "viem/ens";

const fel = (m, kod = 400) => Object.assign(new Error(m), { kod });

const KEDJOR = {
  base: { chain: base, rpc: ["https://base-rpc.publicnode.com", "https://mainnet.base.org"], explorer: "https://basescan.org",
    tokens: { USDC: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", WETH: "0x4200000000000000000000000000000000000006",
      DAI: "0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb", USDT: "0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2", cbBTC: "0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf" } },
  ethereum: { chain: mainnet, rpc: ["https://ethereum-rpc.publicnode.com"], explorer: "https://etherscan.io",
    tokens: { USDC: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", USDT: "0xdAC17F958D2ee523a2206206994597C13D831ec7",
      DAI: "0x6B175474E89094C44Da98b954EedeAC495271d0F", WETH: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2", WBTC: "0x2260FAC5E5542a773Aa44fBCf7e8C30F7a5d1F19" } },
};
const klienter = {};
function klient(namn) {
  const k = KEDJOR[namn];
  if (!k) throw fel("chain must be base or ethereum");
  return (klienter[namn] ||= createPublicClient({ chain: k.chain, transport: fallback(k.rpc.map(u => http(u, { timeout: 20_000 }))) }));
}
const kedjenamn = c => (String(c || "base").toLowerCase() === "eth" ? "ethereum" : String(c || "base").toLowerCase());

async function adressFran(inmatning) {
  const s = String(inmatning || "").trim();
  if (isAddress(s)) return { address: getAddress(s), ens: null };
  if (/\.eth$/i.test(s)) {
    const a = await klient("ethereum").getEnsAddress({ name: normalize(s) });
    if (!a) throw fel(`ENS name ${s} does not resolve`, 404);
    return { address: a, ens: s };
  }
  throw fel("Provide a valid 0x address or .eth name");
}

export async function wallet(q) {
  const chain = kedjenamn(q.chain);
  const c = klient(chain);
  const { address, ens } = await adressFran(q.address);
  const extra = String(q.tokens || "").split(",").map(s => s.trim()).filter(isAddress).slice(0, 20);
  const tokenLista = [...Object.entries(KEDJOR[chain].tokens).map(([sym, a]) => ({ a, sym })), ...extra.map(a => ({ a, sym: null }))];
  const [native, ...saldon] = await Promise.all([
    c.getBalance({ address }),
    ...tokenLista.map(async ({ a, sym }) => {
      try {
        const [bal, dec, s] = await Promise.all([
          c.readContract({ address: a, abi: erc20Abi, functionName: "balanceOf", args: [address] }),
          c.readContract({ address: a, abi: erc20Abi, functionName: "decimals" }),
          sym ? Promise.resolve(sym) : c.readContract({ address: a, abi: erc20Abi, functionName: "symbol" }).catch(() => "?"),
        ]);
        return { token: s, contract: a, balance: formatUnits(bal, dec) };
      } catch { return { token: sym || "?", contract: a, error: "not an ERC-20 on this chain" }; }
    }),
  ]);
  const txCount = await c.getTransactionCount({ address });
  const kod = await c.getCode({ address });
  return {
    chain, address, ens, isContract: Boolean(kod && kod !== "0x"), transactionsSent: txCount,
    native: { symbol: "ETH", balance: formatUnits(native, 18) },
    tokens: saldon.filter(t => t.error || Number(t.balance) > 0 || extra.includes(t.contract)),
    explorer: `${KEDJOR[chain].explorer}/address/${address}`,
  };
}

export async function token(q) {
  const chain = kedjenamn(q.chain);
  const c = klient(chain);
  if (!isAddress(String(q.address || ""))) throw fel("Provide token contract address");
  const a = getAddress(q.address);
  const kod = await c.getCode({ address: a });
  if (!kod || kod === "0x") throw fel("No contract at this address on " + chain, 404);
  const las = fn => c.readContract({ address: a, abi: erc20Abi, functionName: fn }).catch(() => null);
  const [name, symbol, decimals, supply] = await Promise.all([las("name"), las("symbol"), las("decimals"), las("totalSupply")]);
  if (symbol == null && supply == null) throw fel("Contract does not implement ERC-20", 404);
  return { chain, address: a, name, symbol, decimals, totalSupply: supply != null && decimals != null ? formatUnits(supply, decimals) : null,
    bytecodeSize: (kod.length - 2) / 2, explorer: `${KEDJOR[chain].explorer}/token/${a}`,
    note: "Onchain facts only. Not investment advice; verify the contract before interacting." };
}

export async function ens(q) {
  const c = klient("ethereum");
  const s = String(q.name ?? q.address ?? "").trim();
  if (isAddress(s)) {
    const namn = await c.getEnsName({ address: getAddress(s) });
    return { address: getAddress(s), name: namn || null };
  }
  if (/\.[a-z]{2,}$/i.test(s)) {
    const n = normalize(s);
    const [address, avatar] = await Promise.all([c.getEnsAddress({ name: n }), c.getEnsAvatar({ name: n }).catch(() => null)]);
    if (!address) throw fel(`${s} does not resolve`, 404);
    return { name: s, address, avatar };
  }
  throw fel("Provide name (vitalik.eth) or address (0x...)");
}

const TRANSFER = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");
export async function transfers(q) {
  const chain = kedjenamn(q.chain);
  const c = klient(chain);
  const { address } = await adressFran(q.address);
  const tokenAdr = q.token && isAddress(q.token) ? getAddress(q.token) : KEDJOR[chain].tokens.USDC;
  const block = await c.getBlockNumber();
  const antal = BigInt(Math.min(5000, Math.max(100, Number(q.blocks) || 2000)));
  const from = block - antal;
  const [ut, in_, dec, sym] = await Promise.all([
    c.getLogs({ address: tokenAdr, event: TRANSFER, args: { from: address }, fromBlock: from, toBlock: block }),
    c.getLogs({ address: tokenAdr, event: TRANSFER, args: { to: address }, fromBlock: from, toBlock: block }),
    c.readContract({ address: tokenAdr, abi: erc20Abi, functionName: "decimals" }),
    c.readContract({ address: tokenAdr, abi: erc20Abi, functionName: "symbol" }).catch(() => "?"),
  ]);
  const rader = [...ut.map(l => ({ l, dir: "out" })), ...in_.map(l => ({ l, dir: "in" }))]
    .sort((a, b) => Number(b.l.blockNumber - a.l.blockNumber))
    .slice(0, 200)
    .map(({ l, dir }) => ({ direction: dir, from: l.args.from, to: l.args.to, amount: formatUnits(l.args.value, dec),
      block: Number(l.blockNumber), tx: l.transactionHash }));
  return { chain, address, token: { symbol: sym, contract: tokenAdr }, blocksScanned: Number(antal), latestBlock: Number(block),
    count: rader.length, transfers: rader, note: "Base ≈ 2 s/block (5000 blocks ≈ 2.8 h); Ethereum ≈ 12 s/block (5000 ≈ 17 h)." };
}

// RPC-fel (överbelastning, rate limit) blir 503 så att kunden inte debiteras
export function skyddaRpc(fn) {
  return async q => {
    try { return await fn(q); }
    catch (e) {
      if (e.kod) throw e;
      throw fel(`Blockchain node busy or unavailable (${e.shortMessage || e.message}`.slice(0, 120) + "), try again", 503);
    }
  };
}

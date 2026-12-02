// Agentens kassa: läser saldot direkt från blockkedjan och betalar inköp.

import { createPublicClient, http, erc20Abi } from "viem";
import { base, baseSepolia } from "viem/chains";
import { privateKeyToAccount } from "viem/accounts";
import { wrapFetchWithPaymentFromConfig, decodePaymentResponseHeader } from "@x402/fetch";
import { ExactEvmScheme } from "@x402/evm";

const USDC = {
  "eip155:84532": { chain: baseSepolia, adress: "0x036CbD53842c5426634e7929541eC2318f3dCF7e" },
  "eip155:8453": { chain: base, adress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" },
};

export function skapaKassa({ privatNyckel, network, maxPerInkopUSD }) {
  const konto = privateKeyToAccount(privatNyckel);
  const { chain, adress } = USDC[network];
  const klient = createPublicClient({ chain, transport: http() });

  let godkantPris = 0;
  const betalaFetch = wrapFetchWithPaymentFromConfig(fetch, {
    schemes: [{ network, client: new ExactEvmScheme(konto) }],
    paymentRequirementsSelector: (_v, krav) => {
      const ok = krav.find(k => k.network === network && Number(k.amount) / 1e6 <= maxPerInkopUSD);
      if (!ok) throw new Error(`Spärr: inköp dyrare än $${maxPerInkopUSD}`);
      godkantPris = Number(ok.amount) / 1e6;
      return ok;
    },
  });

  return {
    adress: konto.address,

    async saldoUSD() {
      const b = await klient.readContract({ address: adress, abi: erc20Abi, functionName: "balanceOf", args: [konto.address] });
      return Number(b) / 1e6;
    },

    // Köper från en annan x402-tjänst. Returnerar { data, prisUSD, transaktion } eller kastar fel.
    async kop(url) {
      const svar = await betalaFetch(url);
      const h = svar.headers.get("PAYMENT-RESPONSE");
      const kvitto = h ? decodePaymentResponseHeader(h) : null;
      if (!svar.ok || !kvitto?.success) throw new Error(kvitto?.errorReason || `HTTP ${svar.status}`);
      return { data: await svar.json(), prisUSD: godkantPris, transaktion: kvitto.transaction };
    },
  };
}

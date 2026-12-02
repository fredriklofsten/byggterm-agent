// Gemensam betalningsuppsättning för alla tjänster:
//  - flera facilitatorer med automatiskt byte om en slutar fungera
//  - Bazaar-tillägget så att tjänsterna syns på x402-marknaden

import { x402ResourceServer } from "@x402/express";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { bazaarResourceServerExtension } from "@x402/extensions/bazaar";

export const NATVERK = {
  test: "eip155:84532", // Base Sepolia – låtsaspengar
  riktigt: "eip155:8453", // Base – riktig USDC
};

// Ordning: först PayAI (gratis på testnätet), sedan Coinbase.
const STANDARD_FACILITATORER = ["https://facilitator.payai.network", "https://x402.dexter.cash", "https://x402.org/facilitator"];

// En facilitator som provar nästa i listan om den första misslyckas.
// Dubbel debitering är omöjlig: varje betalning har ett unikt engångsnummer (nonce) på blockkedjan.
export class ReservFacilitator {
  constructor(urls) {
    this.klienter = urls.map(url => new HTTPFacilitatorClient({ url }));
  }

  async #prova(namn, fn, arFel) {
    let sista;
    for (const k of this.klienter) {
      try {
        const svar = await fn(k);
        if (!arFel(svar)) return svar;
        sista = svar;
        console.warn(`⚠️  ${k.url} kunde inte ${namn}: ${svar.errorReason || svar.invalidReason}. Provar nästa...`);
      } catch (e) {
        sista = e;
        console.warn(`⚠️  ${k.url} svarar inte (${namn}): ${e.message}. Provar nästa...`);
      }
    }
    if (sista instanceof Error) throw sista;
    return sista;
  }

  verify(payload, krav) {
    // Bara tekniska fel ska ge byte – en ogiltig betalning är ogiltig överallt
    return this.#prova("verifiera", k => k.verify(payload, krav), () => false);
  }

  settle(payload, krav) {
    // Byt facilitator om överföringen misslyckas av tekniska skäl (t.ex. slut på gas)
    return this.#prova("föra över", k => k.settle(payload, krav),
      s => !s.success && /transaction_failed|unexpected|timeout|network/i.test(s.errorReason || ""));
  }

  async getSupported() {
    const alla = await Promise.allSettled(this.klienter.map(k => k.getSupported()));
    const ok = alla.filter(a => a.status === "fulfilled").map(a => a.value);
    if (!ok.length) throw new Error("Ingen facilitator svarar");
    return {
      kinds: ok.flatMap(s => s.kinds || []),
      extensions: [...new Set(ok.flatMap(s => s.extensions || []))],
      signers: Object.assign({}, ...ok.map(s => s.signers || {})),
    };
  }
}

export function skapaResursServer(natverk) {
  const urls = process.env.FACILITATOR_URL
    ? process.env.FACILITATOR_URL.split(",").map(s => s.trim())
    : STANDARD_FACILITATORER;
  return new x402ResourceServer(new ReservFacilitator(urls))
    .register(natverk, new ExactEvmScheme())
    .registerExtension(bazaarResourceServerExtension);
}

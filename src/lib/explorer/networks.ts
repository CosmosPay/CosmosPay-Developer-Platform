/* The Cosmos Explorer's network ids (explorer.cosmospay.lat, a separate app), and how a network of
   this platform (`NetworkId`, src/lib/chains.ts) and its tier read there. The explorer names a
   mainnet by the chain and a test network by the chain plus the test network's own name, so the
   mapping is a table, not a rule. A network the explorer does not index (Bitcoin, NEAR, Tron and
   the other non-EVM deposit networks, Hyperliquid) has no id: null. Pure, so it is unit-tested. */
import type { NetworkId, Tier } from "@/lib/chains";

/** Every network id the explorer knows, mainnets and test networks. */
export const EXPLORER_NETWORK_IDS = [
  "stellar", "stellar-testnet",
  "solana", "solana-devnet",
  "monad", "monad-testnet",
  "arc", "arc-testnet",
  "ethereum", "ethereum-sepolia",
  "base", "base-sepolia",
  "arbitrum", "arbitrum-sepolia",
  "polygon", "polygon-amoy",
  "bnb", "bnb-testnet",
  "optimism", "optimism-sepolia",
  "avalanche", "avalanche-fuji",
  "plasma", "plasma-testnet",
  "gnosis", "gnosis-chiado",
  "scroll", "scroll-sepolia",
  "berachain", "berachain-bepolia",
  "abstract", "abstract-testnet",
  "xlayer", "xlayer-testnet",
  "robinhood", "robinhood-testnet",
] as const;
export type ExplorerNetworkId = (typeof EXPLORER_NETWORK_IDS)[number];

const EXPLORER_NETWORKS: Partial<Record<NetworkId, Record<Tier, ExplorerNetworkId>>> = {
  stellar: { public: "stellar", testnet: "stellar-testnet" },
  solana: { public: "solana", testnet: "solana-devnet" },
  monad: { public: "monad", testnet: "monad-testnet" },
  arc: { public: "arc", testnet: "arc-testnet" },
  eth: { public: "ethereum", testnet: "ethereum-sepolia" },
  base: { public: "base", testnet: "base-sepolia" },
  arb: { public: "arbitrum", testnet: "arbitrum-sepolia" },
  pol: { public: "polygon", testnet: "polygon-amoy" },
  bsc: { public: "bnb", testnet: "bnb-testnet" },
  op: { public: "optimism", testnet: "optimism-sepolia" },
  avax: { public: "avalanche", testnet: "avalanche-fuji" },
  plasma: { public: "plasma", testnet: "plasma-testnet" },
  gnosis: { public: "gnosis", testnet: "gnosis-chiado" },
  scroll: { public: "scroll", testnet: "scroll-sepolia" },
  bera: { public: "berachain", testnet: "berachain-bepolia" },
  abs: { public: "abstract", testnet: "abstract-testnet" },
  xlayer: { public: "xlayer", testnet: "xlayer-testnet" },
  hood: { public: "robinhood", testnet: "robinhood-testnet" },
};

/** The explorer's id for `chain` on `tier`, or null when the explorer does not index it. */
export function explorerNetworkId(chain: string | null | undefined, tier: Tier): ExplorerNetworkId | null {
  if (!chain || !Object.prototype.hasOwnProperty.call(EXPLORER_NETWORKS, chain)) return null;
  return EXPLORER_NETWORKS[chain as NetworkId]?.[tier] ?? null;
}

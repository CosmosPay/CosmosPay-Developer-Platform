# Cosmos Pay on Stellar mainnet

Cosmos Pay's developer platform (dev.cosmospay.lat) moves money on Stellar mainnet through Soroban
contracts. Every transaction is built for the person's own Stellar account, signed in their own
wallet (Freighter, LOBSTR, xBull, the Cosmos Pay Wallet or any wallet that returns a signed XDR) and
sent from the dashboard. Cosmos Pay never holds a key.

Two paths reach a contract:

- **Built by the Payments API.** The dashboard asks the Payments API (the
  [community server](https://github.com/CosmosPay/CosmosPay-Community-Server)) for the transaction
  through its own proxies under `src/pages/api/`. The server builds and simulates it for the
  person's account and answers the unsigned XDR, the dashboard has it signed, and the server sends
  the signed envelope.
- **Built in the browser.** The dashboard calls the contract itself through
  [`src/lib/soroban-browser.ts`](../src/lib/soroban-browser.ts) and a public Soroban RPC: it builds
  the call for the signer's account, the RPC simulates and assembles it, the wallet signs it, and
  the page sends it and follows it until a ledger takes it.

## Contracts

| Contract | Address | Whose |
| :--- | :--- | :--- |
| USDT0 fee wrapper | [`CDAYCXRZED6MDKETBJSSFLF66LDHXZFTRXTIZXVYEIIM76MTFPH5STC3`](https://stellar.expert/explorer/public/contract/CDAYCXRZED6MDKETBJSSFLF66LDHXZFTRXTIZXVYEIIM76MTFPH5STC3) | **Cosmos Pay's, deployed by us** |
| USDT0 token bridge (Tether's) | [`CBOWOLFSDM5PZXNFIVDMP5NZ7U2GSIHED6H6R446QOHF266XINKUMMF6`](https://stellar.expert/explorer/public/contract/CBOWOLFSDM5PZXNFIVDMP5NZ7U2GSIHED6H6R446QOHF266XINKUMMF6) | Called by Cosmos Pay |
| USDC bridge router (Circle's) | [`CBZV3HBP672BV7FF3ZILVT4CNPW3N5V2WTJ2LAGOAYW5R7L2D5SLUDFZ`](https://stellar.expert/explorer/public/contract/CBZV3HBP672BV7FF3ZILVT4CNPW3N5V2WTJ2LAGOAYW5R7L2D5SLUDFZ) | Called by Cosmos Pay |
| USDC yield vault | [`CAWM7NKSYG2ITJW2MYYJWJ5ULGCJLDB6MXZIWPL3VPRG5TDVLJ66IMWR`](https://stellar.expert/explorer/public/contract/CAWM7NKSYG2ITJW2MYYJWJ5ULGCJLDB6MXZIWPL3VPRG5TDVLJ66IMWR) | Called by Cosmos Pay |

**The USDT0 fee wrapper is ours.** It pays Cosmos Pay's commission (and a merchant's fee, when there
is one) out of the sender's USDT0 and then calls the USDT0 bridge's `send` with the same arguments,
all in one Soroban transaction the sender signs once.

| | |
| :--- | :--- |
| Source | [`contracts/soroban/usdt0-fee-wrapper/src/lib.rs`](https://github.com/CosmosPay/CosmosPay-Community-Server/blob/65276fa0cd44f0846f4e9cf01a20969fe2eb41b9/contracts/soroban/usdt0-fee-wrapper/src/lib.rs) |
| Deployer | Cosmos Pay's mainnet fee wallet, [`GARMB7W3FCR3GKIM3FLWVJASC2PUZ4VHUJZTNJVWWKNTCJNKO6TBCT76`](https://stellar.expert/explorer/public/account/GARMB7W3FCR3GKIM3FLWVJASC2PUZ4VHUJZTNJVWWKNTCJNKO6TBCT76) |
| Deploy | [wasm upload](https://stellar.expert/explorer/public/tx/ff8244e1b0f6bc0d2aa47e0cc6a7bb4dc602e8082af08d0233330163d083eb4a) and [contract creation](https://stellar.expert/explorer/public/tx/bfd4d1fc8c607f24e0b289b7cd3b090330bb1d7135c782deec0f9378751aeda0), 2026-11-09 |

## The five functions

Links into the Payments API are pinned to commit
[`65276fa`](https://github.com/CosmosPay/CosmosPay-Community-Server/tree/65276fa0cd44f0846f4e9cf01a20969fe2eb41b9)
of the community server; links into this repository are relative to this file.

### 1. USDT0 fee wrapper `send(from, fees, send_param, messaging_fee, refund_address)`

**What it does.** Sends USDT0 from Stellar to another network and takes Cosmos Pay's commission in
the same transaction: the wrapper transfers each fee (`Fee { amount, wallet }`) from the sender to
its wallet, then calls the USDT0 bridge's `send`, which burns the USDT0 on Stellar and has it minted
on the destination network. The sender signs one authorization for all of it.

**Where in the product.** Dashboard > Swaps > New swap, paying USDT0 on Stellar and receiving USDT0
(or USDT) on another network: the swap widget picks the route "USDT0 bridge". The transfer's screen
then shows the wallets to sign with, the XDR and a box for a signed XDR from any other wallet, and it
follows the transfer to its destination.

**Where it is called.**
- The widget asks for the transfer:
  [`src/components/cosmos/dashboard/components/SwapWidget.tsx#L222`](../src/components/cosmos/dashboard/components/SwapWidget.tsx#L222)
  (`api.create("usdt0", ...)`), through the proxy
  [`src/pages/api/usdt0/transfers/index.ts#L36`](../src/pages/api/usdt0/transfers/index.ts#L36).
- The Payments API builds the call on the wrapper when there are fees:
  [`src/usdt0/usdt0-oft.client.ts#L111`](https://github.com/CosmosPay/CosmosPay-Community-Server/blob/65276fa0cd44f0846f4e9cf01a20969fe2eb41b9/src/usdt0/usdt0-oft.client.ts#L111).
- The person signs it:
  [`src/components/cosmos/dashboard/components/SwapDetails.tsx#L390`](../src/components/cosmos/dashboard/components/SwapDetails.tsx#L390)
  (`StellarWalletSign`), and the dashboard submits it:
  [`SwapDetails.tsx#L351`](../src/components/cosmos/dashboard/components/SwapDetails.tsx#L351),
  through [`src/pages/api/usdt0/transfers/[id]/submit.ts#L23`](../src/pages/api/usdt0/transfers/[id]/submit.ts#L23).

### 2. USDT0 token bridge `send(from, send_param, messaging_fee, refund_address)`

**What it does.** The same transfer with nothing to charge: the USDT0 bridge burns the sender's
USDT0 on Stellar, pays the cross-chain message's fee in XLM and has the USDT0 minted to the
recipient on the destination network.

**Where in the product.** The same screen as function 1. The Payments API calls the bridge directly
whenever the transfer has no fee to pay, for example when the sender is Cosmos Pay's own fee wallet
(a commission to itself is no commission).

**Where it is called.**
- The same request from the widget:
  [`SwapWidget.tsx#L222`](../src/components/cosmos/dashboard/components/SwapWidget.tsx#L222).
- The Payments API charges no commission to the fee wallet:
  [`src/usdt0/usdt0.service.ts#L667`](https://github.com/CosmosPay/CosmosPay-Community-Server/blob/65276fa0cd44f0846f4e9cf01a20969fe2eb41b9/src/usdt0/usdt0.service.ts#L667),
  so there is no fee leg ([`#L708`](https://github.com/CosmosPay/CosmosPay-Community-Server/blob/65276fa0cd44f0846f4e9cf01a20969fe2eb41b9/src/usdt0/usdt0.service.ts#L708)),
  and it calls the bridge itself:
  [`src/usdt0/usdt0-oft.client.ts#L130`](https://github.com/CosmosPay/CosmosPay-Community-Server/blob/65276fa0cd44f0846f4e9cf01a20969fe2eb41b9/src/usdt0/usdt0-oft.client.ts#L130).
- Signed and submitted on the same screen:
  [`SwapDetails.tsx#L390`](../src/components/cosmos/dashboard/components/SwapDetails.tsx#L390) and
  [`#L351`](../src/components/cosmos/dashboard/components/SwapDetails.tsx#L351).

### 3. USDC bridge router `exec(...)`

**What it does.** Sends USDC from Stellar to Ethereum, Arbitrum, Avalanche, Base, Monad, Optimism,
Polygon or Solana. In one call the router pays Cosmos Pay's commission in USDC (`transfer` to the
fee wallet), approves the token messenger on the sender's USDC and burns it with
`deposit_for_burn_with_hook`, leaving a hook that has the USDC minted to the recipient on the
destination network. The burn is attested in
about a minute and the screen follows it until the USDC is minted.

**Where in the product.** Dashboard > Swaps > New swap, paying USDC on Stellar and receiving USDC on
one of those networks: the widget picks the route "USDC bridge" (ahead of the cross-chain swap,
since it is cheaper) and asks for the recipient's address on that network. The transfer's screen
then shows the wallets to sign with, the bridge fee at most, what arrives at least, and the status
(burned, being confirmed, minting, delivered).

**Where it is called.**
- The route: [`src/lib/swap-catalog.ts#L205`](../src/lib/swap-catalog.ts#L205).
- The widget asks for the transfer:
  [`SwapWidget.tsx#L222`](../src/components/cosmos/dashboard/components/SwapWidget.tsx#L222)
  (`api.create("cctp", ...)`), through the proxy
  [`src/pages/api/cctp/transfers/index.ts#L22`](../src/pages/api/cctp/transfers/index.ts#L22).
- The Payments API lists the calls inside it
  ([`src/cctp/cctp-burn.ts#L192`](https://github.com/CosmosPay/CosmosPay-Community-Server/blob/65276fa0cd44f0846f4e9cf01a20969fe2eb41b9/src/cctp/cctp-burn.ts#L192))
  and builds the router's `exec`:
  [`src/cctp/cctp.service.ts#L657`](https://github.com/CosmosPay/CosmosPay-Community-Server/blob/65276fa0cd44f0846f4e9cf01a20969fe2eb41b9/src/cctp/cctp.service.ts#L657).
- The person signs it:
  [`SwapDetails.tsx#L499`](../src/components/cosmos/dashboard/components/SwapDetails.tsx#L499), and
  the dashboard submits it:
  [`SwapDetails.tsx#L454`](../src/components/cosmos/dashboard/components/SwapDetails.tsx#L454),
  through [`src/pages/api/cctp/transfers/submit.ts#L22`](../src/pages/api/cctp/transfers/submit.ts#L22).

### 4. USDC yield vault `deposit(amounts_desired, amounts_min, from, invest)`

**What it does.** Puts the account's USDC into a vault that lends it, and mints the vault's shares
to the account. The dashboard sends `invest: true`, so the USDC goes to work at once, and the
amount itself as the minimum (one asset, nothing to swap).

**Where in the product.** Dashboard > Liquidity > USDC vault (Production): the account (one of the
organization's Stellar wallets), the vault's share price, what it manages, the account's shares and
their value, read live from the contract. "Deposit USDC" asks for the amount, builds the
transaction, and the account signs it in its wallet or pastes a signed XDR.

**Where it is called.**
- The tab: [`src/components/cosmos/dashboard/views/LiquidityView.tsx#L213`](../src/components/cosmos/dashboard/views/LiquidityView.tsx#L213).
- The deposit is built:
  [`src/components/cosmos/dashboard/components/YieldVaultPanel.tsx#L141`](../src/components/cosmos/dashboard/components/YieldVaultPanel.tsx#L141),
  by [`buildVaultDeposit`](../src/lib/soroban-browser.ts#L91).
- Signed and sent:
  [`YieldVaultPanel.tsx#L152`](../src/components/cosmos/dashboard/components/YieldVaultPanel.tsx#L152),
  by [`sendSigned`](../src/lib/soroban-browser.ts#L103).
- The reads (`fetch_total_managed_funds`, `total_supply`, `balance`) only simulate:
  [`readVaultState`](../src/lib/soroban-browser.ts#L45) and [`readShares`](../src/lib/soroban-browser.ts#L55).

### 5. USDC yield vault `withdraw(withdraw_shares, min_amounts_out, from)`

**What it does.** Burns the account's vault shares and pays the USDC they are worth back to the
account, with what has been earned since the deposit. The dashboard computes the shares that pay out
the amount asked for (every share with "Max") and refuses less than 99% of their value at the
current rate ([`src/lib/yield-vault.ts`](../src/lib/yield-vault.ts)).

**Where in the product.** The same tab: "Withdraw USDC" asks for the amount (or "Max"), shows the
shares burned and the minimum received, and builds the transaction to sign.

**Where it is called.**
- Built: [`YieldVaultPanel.tsx#L141`](../src/components/cosmos/dashboard/components/YieldVaultPanel.tsx#L141),
  by [`buildVaultWithdraw`](../src/lib/soroban-browser.ts#L97).
- Signed and sent: [`YieldVaultPanel.tsx#L152`](../src/components/cosmos/dashboard/components/YieldVaultPanel.tsx#L152),
  by [`sendSigned`](../src/lib/soroban-browser.ts#L103).

## Mainnet invocations

One transaction per function, each from the dashboard at dev.cosmospay.lat.

| # | Function | Transaction |
| :--- | :--- | :--- |
| 1 | USDT0 fee wrapper `send` | pending |
| 2 | USDT0 token bridge `send` | pending |
| 3 | USDC bridge router `exec` | pending |
| 4 | USDC yield vault `deposit` | pending |
| 5 | USDC yield vault `withdraw` | pending |

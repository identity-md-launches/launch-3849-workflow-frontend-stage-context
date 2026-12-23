import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createConfig, injected, unstable_connector, WagmiProvider } from "wagmi";
import { App } from "./App.tsx";
import { loadDeployment, type Deployment } from "./config.ts";
import "./styles.css";
import { WalletProvider } from "./wallet.tsx";

/** Injected wallets only, found by EIP-6963. The transport is the connected wallet, never a public RPC. */
const wagmiConfig = ({ chain }: Deployment) =>
  createConfig({
    chains: [chain],
    multiInjectedProviderDiscovery: true,
    connectors: [injected()],
    transports: { [chain.id]: unstable_connector(injected) },
  });

const root = createRoot(document.getElementById("root")!);
loadDeployment().then(
  (deployment) =>
    root.render(
      <StrictMode>
        <WagmiProvider config={wagmiConfig(deployment)}>
          <QueryClientProvider client={new QueryClient()}>
            <WalletProvider deployment={deployment}>
              <App />
            </WalletProvider>
          </QueryClientProvider>
        </WagmiProvider>
      </StrictMode>,
    ),
  (error: Error) =>
    root.render(
      <main className="fatal" role="alert">
        <h1>Unable to load the contract details</h1>
        <p>{error.message}. Claiming is off until this is fixed. Reload the page to try again.</p>
      </main>,
    ),
);

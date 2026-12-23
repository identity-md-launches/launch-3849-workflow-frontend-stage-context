/**
 * The site's one configuration. Every deployed address, the chain, public RPC URLs and ABI paths come
 * from imd-deployment.json, which is exported beside this page. Nothing here repeats them.
 */
import { defineChain, keccak256, parseAbi, stringToBytes, type Abi, type Address, type Chain, type Hex } from "viem";

export const SITE_NAME = "Personal Superposition Token";
const DEPLOYMENT_FILE = "imd-deployment.json";
/** The published allowlist and tree, exported beside this page. */
export const ALLOWLIST_FILE = "data/allowlist.json";
export const TREE_FILE = "data/tree.json";

export interface PoolKey {
  currency0: Address;
  currency1: Address;
  fee: number;
  tickSpacing: number;
  hooks: Address;
}
interface Network {
  chainId: number;
  name: string;
  testnet: boolean;
  rpcUrls: string[];
  explorer: string;
  nativeCurrency: { name: string; symbol: string; decimals: number };
  faucets: string[];
  uniswapV4: {
    poolManager: Address;
    universalRouter: Address;
    quoter: Address;
    stateView: Address;
    positionManager: Address;
    permit2: Address;
    extendedSwapParams?: boolean;
  };
}
export interface AddChain {
  chainId: Hex;
  chainName: string;
  rpcUrls: string[];
  nativeCurrency: { name: string; symbol: string; decimals: number };
  blockExplorerUrls: string[];
}
export interface DeploymentFile {
  version: 1;
  launchId: string;
  chainId: number;
  sourceCommit: string;
  attestationHash: string;
  contracts: { name: string; address: Address; abiHash: string; abiPath: string }[];
  assets: { path: string; sha256: string }[];
  poolKey: PoolKey;
  network: Network;
  walletAddChain: AddChain;
}
export interface Contract {
  address: Address;
  abi: Abi;
}
export interface Deployment {
  file: DeploymentFile;
  chain: Chain;
  place: Contract;
  token: Contract;
}

/** The hash the deployment handoff records: Keccak-256 of the ABI as JSON with sorted keys and no spaces. */
export function abiHash(abi: unknown): string {
  const canonical = (value: unknown): string => {
    if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
    if (value && typeof value === "object") {
      const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1));
      return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
    }
    return JSON.stringify(value);
  };
  return keccak256(stringToBytes(canonical(abi))).slice(2);
}

export async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(new URL(path, document.baseURI));
  if (!response.ok) throw new Error(`${path} answered ${response.status}`);
  return (await response.json()) as T;
}

export async function loadDeployment(): Promise<Deployment> {
  const file = await getJson<DeploymentFile>(DEPLOYMENT_FILE);
  const { network } = file;
  if (file.chainId !== network.chainId) throw new Error("The deployment file names two different chains");
  const contract = async (name: string): Promise<Contract> => {
    const entry = file.contracts.find((c) => c.name === name);
    if (!entry) throw new Error(`${name} is missing from the deployment file`);
    const abi = await getJson<Abi>(entry.abiPath);
    if (abiHash(abi) !== entry.abiHash) throw new Error(`The ABI for ${name} does not match its published hash`);
    return { address: entry.address, abi };
  };
  const [place, token] = await Promise.all([contract("PersonalSuperpositionToken"), contract("LaunchToken")]);
  const chain = defineChain({
    id: network.chainId,
    name: network.name,
    testnet: network.testnet,
    nativeCurrency: network.nativeCurrency,
    rpcUrls: { default: { http: network.rpcUrls } },
    blockExplorers: { default: { name: "Etherscan", url: network.explorer } },
  });
  return { file, chain, place, token };
}

const POOL_KEY = "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }";

/** Interfaces of the Uniswap v4 contracts named in the deployment file's network block. */
export const quoterAbi = parseAbi([
  POOL_KEY,
  "struct QuoteParams { PoolKey poolKey; bool zeroForOne; uint128 exactAmount; bytes hookData; }",
  "function quoteExactInputSingle(QuoteParams params) returns (uint256 amountOut, uint256 gasEstimate)",
  "error UnexpectedRevertBytes(bytes revertData)",
  "error NotEnoughLiquidity(bytes32 poolId)",
]);
export const stateViewAbi = parseAbi([
  "function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)",
]);
export const routerAbi = parseAbi([
  "function execute(bytes commands, bytes[] inputs, uint256 deadline) payable",
  "error ExecutionFailed(uint256 commandIndex, bytes message)",
  "error TransactionDeadlinePassed()",
  "error V4TooLittleReceived(uint256 minAmountOutReceived, uint256 amountReceived)",
  "error V4TooMuchRequested(uint256 maxAmountInRequested, uint256 amountRequested)",
  "error AllowanceExpired(uint256 deadline)",
  "error InsufficientAllowance(uint256 amount)",
]);
export const permit2Abi = parseAbi([
  "function allowance(address user, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
  "function approve(address token, address spender, uint160 amount, uint48 expiration)",
  "event Approval(address indexed owner, address indexed token, address indexed spender, uint160 amount, uint48 expiration)",
]);
export const poolManagerAbi = parseAbi([
  "event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)",
]);

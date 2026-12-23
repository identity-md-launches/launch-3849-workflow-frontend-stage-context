# Deployment receipt

The PLACE collection, `PersonalSuperpositionToken`, is live on Sepolia.

| Item | Value |
|---|---|
| Chain ID | `11155111` |
| Contract address | [`0x14ba4c6160eab31035cc7141cb2ef9ce822027bf`](https://sepolia.etherscan.io/address/0x14ba4c6160eab31035cc7141cb2ef9ce822027bf) |
| Transaction hash | [`0x9a42434013e9b42abb15dbf5620ea2a0cad53610d4b06359cd88558f5a2327d1`](https://sepolia.etherscan.io/tx/0x9a42434013e9b42abb15dbf5620ea2a0cad53610d4b06359cd88558f5a2327d1) |
| Block | `12396903`, 2026-12-23 14:50:36 UTC |
| Status | `1`, success |
| Deployer | Launch factory `0x84cf2bc1dc2af577dba5d62e26f90d041ca38f7a`, which created the contract with `CREATE2` |
| Transaction sender | `0xcecc29b037f5064fcdf45a5c318f132ef76aa551`, which called the factory |

## Constructor arguments

| Argument | Type | Value |
|---|---|---|
| `treasury_` | `address` | `0x293a101c65a367263141e0f354f1c6fcd190cef3` |
| `merkleRoot_` | `bytes32` | `0x994fd80a624ff4d46c9f1ef16a202ca22b935a087f9ec448b405507c4588efdc` |

ABI-encoded:

```
0x000000000000000000000000293a101c65a367263141e0f354f1c6fcd190cef3994fd80a624ff4d46c9f1ef16a202ca22b935a087f9ec448b405507c4588efdc
```

The same transaction created the separate P$T ERC-20, `LaunchToken`, at `0x6232383d32ecdac6e9761175c88756237660c6e8`. Its constructor takes no arguments.

## How to check it

With Foundry's `cast` and any Sepolia RPC:

```sh
export ETH_RPC_URL=https://ethereum-sepolia-rpc.publicnode.com
cast receipt 0x9a42434013e9b42abb15dbf5620ea2a0cad53610d4b06359cd88558f5a2327d1
cast call 0x14ba4c6160eab31035cc7141cb2ef9ce822027bf "treasury()(address)"
cast call 0x14ba4c6160eab31035cc7141cb2ef9ce822027bf "merkleRoot()(bytes32)"
```

The receipt's `from` is the sender and its `to` is the factory. Its `contractAddress` is empty, because the factory created the contract inside the call. To see that step, replay the transaction locally with `cast run --quick` and the same hash.

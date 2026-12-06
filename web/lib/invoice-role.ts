import { isAddressEqual, type Address, zeroAddress } from "viem";

export type WalletRole =
  | "disconnected"
  | "seller"
  | "buyer"
  | "resolver"
  | "unrelated";

export function walletRole(input: {
  connected?: Address;
  seller: Address;
  buyer: Address;
  resolver?: Address;
}): WalletRole {
  const { connected, seller, buyer, resolver } = input;
  if (!connected) {
    return "disconnected";
  }
  if (resolver && isAddressEqual(connected, resolver)) {
    return "resolver";
  }
  if (!isAddressEqual(seller, zeroAddress) && isAddressEqual(connected, seller)) {
    return "seller";
  }
  if (!isAddressEqual(buyer, zeroAddress) && isAddressEqual(connected, buyer)) {
    return "buyer";
  }
  return "unrelated";
}

export const walletRoleLabel: Record<WalletRole, string> = {
  disconnected: "Disconnected",
  seller: "Seller",
  buyer: "Buyer",
  resolver: "Resolver",
  unrelated: "Unrelated wallet",
};

import { UserRejectedRequestError } from "viem";

export function isUserRejection(error: unknown): boolean {
  if (error instanceof UserRejectedRequestError) {
    return true;
  }
  if (typeof error === "object" && error !== null && "name" in error) {
    return error.name === "UserRejectedRequestError";
  }
  return false;
}

function errorName(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "name" in error) {
    const name = error.name;
    return typeof name === "string" ? name : undefined;
  }
  return undefined;
}

export function walletActionMessage(error: unknown, fallback: string): string {
  if (isUserRejection(error)) {
    return "Request rejected in the wallet.";
  }
  if (errorName(error) === "ProviderNotFoundError") {
    return "No injected wallet found. Install MetaMask or a similar wallet.";
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {Escrow} from "../src/Escrow.sol";

interface IERC20Decimals {
    function decimals() external view returns (uint8);
}

/// @title DeployEscrow
/// @notice Deploys Escrow on QDay Aevum testnet (chain ID 44005).
/// @dev Reads constructor inputs from the environment. Does not print secrets.
contract DeployEscrow is Script {
    uint256 internal constant AEVUM_CHAIN_ID = 44005;
    uint8 internal constant EXPECTED_TUSD8_DECIMALS = 6;

    error WrongChain(uint256 chainId);
    error ZeroTokenAddress();
    error TokenHasNoCode(address token);
    error UnexpectedDecimals(uint8 decimals);
    error ZeroResolverAddress();
    error InvalidWindow();
    error WindowTooLong();

    function run() external {
        if (block.chainid != AEVUM_CHAIN_ID) revert WrongChain(block.chainid);

        uint256 privateKey = vm.envUint("PRIVATE_KEY");
        address token = vm.envAddress("TUSD8_ADDRESS");
        address resolver = vm.envAddress("RESOLVER_ADDRESS");
        uint256 paymentWindow = vm.envUint("PAYMENT_WINDOW");
        uint256 confirmWindow = vm.envUint("CONFIRM_WINDOW");
        if (token == address(0)) revert ZeroTokenAddress();
        if (token.code.length == 0) revert TokenHasNoCode(token);
        uint8 tokenDecimals = IERC20Decimals(token).decimals();
        if (tokenDecimals != EXPECTED_TUSD8_DECIMALS) revert UnexpectedDecimals(tokenDecimals);
        if (resolver == address(0)) revert ZeroResolverAddress();
        if (paymentWindow == 0 || confirmWindow == 0) revert InvalidWindow();
        if (paymentWindow > 365 days || confirmWindow > 365 days) revert WindowTooLong();

        vm.startBroadcast(privateKey);
        Escrow escrow = new Escrow(token, resolver, paymentWindow, confirmWindow);
        vm.stopBroadcast();

        console.log("Escrow", address(escrow));
        console.log("chainId", block.chainid);
        console.log("token", token);
        console.log("resolver", resolver);
        console.log("paymentWindow", paymentWindow);
        console.log("confirmWindow", confirmWindow);
    }
}

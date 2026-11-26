// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Escrow} from "../src/Escrow.sol";
import {MockERC20} from "./Escrow.t.sol";

/// @dev Restricted actor surface for invariant fuzzing. Computes outstanding
/// liabilities from live invoice storage (no vm.store).
contract EscrowHandler is Test {
    uint256 public constant MAX_INVOICES = 50;

    Escrow public immutable escrow;
    MockERC20 public immutable token;
    address public immutable seller;
    address public immutable buyerA;
    address public immutable buyerB;
    address public immutable resolver;

    constructor(
        Escrow escrow_,
        MockERC20 token_,
        address seller_,
        address buyerA_,
        address buyerB_,
        address resolver_
    ) {
        escrow = escrow_;
        token = token_;
        seller = seller_;
        buyerA = buyerA_;
        buyerB = buyerB_;
        resolver = resolver_;
    }

    function createInvoice(uint256 rawAmount, uint256 buyerPick) external {
        // nextInvoiceId starts at 1; IDs 1..50 are the first 50 invoices.
        if (escrow.nextInvoiceId() > MAX_INVOICES) return;

        uint256 amount = bound(rawAmount, 1, 10_000e6);
        address invoiceBuyer = buyerPick % 2 == 0 ? buyerA : buyerB;
        vm.prank(seller);
        escrow.createInvoice(invoiceBuyer, amount);
    }

    function payInvoice(uint256 rawId) external {
        uint256 invoiceId = _existingId(rawId);
        if (invoiceId == 0) return;

        (, address invoiceBuyer, uint256 amount, Escrow.InvoiceStatus status, uint256 createdAt,) =
            escrow.invoices(invoiceId);
        if (status != Escrow.InvoiceStatus.Created) return;
        if (block.timestamp >= createdAt + escrow.paymentWindow()) return;

        token.mint(invoiceBuyer, amount);
        vm.prank(invoiceBuyer);
        token.approve(address(escrow), amount);
        vm.prank(invoiceBuyer);
        escrow.payInvoice(invoiceId);
    }

    function expireInvoice(uint256 rawId) external {
        uint256 invoiceId = _existingId(rawId);
        if (invoiceId == 0) return;
        (,,, Escrow.InvoiceStatus status, uint256 createdAt,) = escrow.invoices(invoiceId);
        if (status != Escrow.InvoiceStatus.Created) return;
        if (block.timestamp < createdAt + escrow.paymentWindow()) return;
        escrow.expireInvoice(invoiceId);
    }

    function confirmDelivery(uint256 rawId) external {
        uint256 invoiceId = _existingId(rawId);
        if (invoiceId == 0) return;
        (, address invoiceBuyer,, Escrow.InvoiceStatus status,,) = escrow.invoices(invoiceId);
        if (status != Escrow.InvoiceStatus.Paid) return;
        vm.prank(invoiceBuyer);
        escrow.confirmDelivery(invoiceId);
    }

    function refundBySeller(uint256 rawId) external {
        uint256 invoiceId = _existingId(rawId);
        if (invoiceId == 0) return;
        (,,, Escrow.InvoiceStatus status,, uint256 paidAt) = escrow.invoices(invoiceId);
        if (status != Escrow.InvoiceStatus.Paid) return;
        if (block.timestamp >= paidAt + escrow.confirmWindow()) return;
        vm.prank(seller);
        escrow.refundBySeller(invoiceId);
    }

    function raiseDispute(uint256 rawId, uint256 partyPick) external {
        uint256 invoiceId = _existingId(rawId);
        if (invoiceId == 0) return;
        (address invoiceSeller, address invoiceBuyer,, Escrow.InvoiceStatus status,, uint256 paidAt) =
            escrow.invoices(invoiceId);
        if (status != Escrow.InvoiceStatus.Paid) return;
        if (block.timestamp >= paidAt + escrow.confirmWindow()) return;
        address caller = partyPick % 2 == 0 ? invoiceBuyer : invoiceSeller;
        vm.prank(caller);
        escrow.raiseDispute(invoiceId);
    }

    function resolveToSeller(uint256 rawId) external {
        uint256 invoiceId = _existingId(rawId);
        if (invoiceId == 0) return;
        (,,, Escrow.InvoiceStatus status,,) = escrow.invoices(invoiceId);
        if (status != Escrow.InvoiceStatus.Disputed) return;
        vm.prank(resolver);
        escrow.resolveDispute(invoiceId, true);
    }

    function resolveToBuyer(uint256 rawId) external {
        uint256 invoiceId = _existingId(rawId);
        if (invoiceId == 0) return;
        (,,, Escrow.InvoiceStatus status,,) = escrow.invoices(invoiceId);
        if (status != Escrow.InvoiceStatus.Disputed) return;
        vm.prank(resolver);
        escrow.resolveDispute(invoiceId, false);
    }

    function claimRelease(uint256 rawId) external {
        uint256 invoiceId = _existingId(rawId);
        if (invoiceId == 0) return;
        (address invoiceSeller,,, Escrow.InvoiceStatus status,, uint256 paidAt) = escrow.invoices(invoiceId);
        if (status != Escrow.InvoiceStatus.Paid) return;
        if (block.timestamp < paidAt + escrow.confirmWindow()) return;
        vm.prank(invoiceSeller);
        escrow.claimRelease(invoiceId);
    }

    function warpTime(uint256 rawSeconds) external {
        uint256 seconds_ = bound(rawSeconds, 1, 8 days);
        vm.warp(block.timestamp + seconds_);
    }

    function donate(uint256 rawAmount) external {
        uint256 amount = bound(rawAmount, 1, 1_000e6);
        token.mint(address(escrow), amount);
    }

    function _existingId(uint256 rawId) internal view returns (uint256) {
        uint256 nextId = escrow.nextInvoiceId();
        if (nextId <= 1) return 0;
        return bound(rawId, 1, nextId - 1);
    }
}

contract EscrowInvariantTest is Test {
    Escrow internal escrow;
    MockERC20 internal token;
    EscrowHandler internal handler;

    function setUp() public {
        token = new MockERC20();
        address seller = makeAddr("invSeller");
        address buyerA = makeAddr("invBuyerA");
        address buyerB = makeAddr("invBuyerB");
        address resolver = makeAddr("invResolver");
        escrow = new Escrow(address(token), resolver, 7 days, 7 days);
        handler = new EscrowHandler(escrow, token, seller, buyerA, buyerB, resolver);

        bytes4[] memory selectors = new bytes4[](11);
        selectors[0] = EscrowHandler.createInvoice.selector;
        selectors[1] = EscrowHandler.payInvoice.selector;
        selectors[2] = EscrowHandler.expireInvoice.selector;
        selectors[3] = EscrowHandler.confirmDelivery.selector;
        selectors[4] = EscrowHandler.refundBySeller.selector;
        selectors[5] = EscrowHandler.raiseDispute.selector;
        selectors[6] = EscrowHandler.resolveToSeller.selector;
        selectors[7] = EscrowHandler.resolveToBuyer.selector;
        selectors[8] = EscrowHandler.claimRelease.selector;
        selectors[9] = EscrowHandler.warpTime.selector;
        selectors[10] = EscrowHandler.donate.selector;

        targetSelector(FuzzSelector({addr: address(handler), selectors: selectors}));
        targetContract(address(handler));
    }

    /// @dev Escrow token balance covers every Paid and Disputed invoice. Donations
    /// (and the unused donate helper) may make the balance strictly larger.
    function invariant_escrowBalanceCoversPaidAndDisputed() public view {
        uint256 outstanding;
        uint256 lastId = escrow.nextInvoiceId() - 1;
        for (uint256 id = 1; id <= lastId; ++id) {
            (,, uint256 amount, Escrow.InvoiceStatus status,,) = escrow.invoices(id);
            if (status == Escrow.InvoiceStatus.Paid || status == Escrow.InvoiceStatus.Disputed) {
                outstanding += amount;
            }
        }
        assertGe(token.balanceOf(address(escrow)), outstanding);
    }
}

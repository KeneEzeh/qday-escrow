// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";
import {Escrow} from "../src/Escrow.sol";

contract MockERC20 is ERC20 {
    constructor() ERC20("Mock tUSD8", "tUSD8") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

contract EscrowTest is Test {
    uint256 internal constant AMOUNT = 100e6;

    MockERC20 internal token;
    Escrow internal escrow;
    address internal seller;
    address internal buyer;

    function setUp() public {
        token = new MockERC20();
        escrow = new Escrow(address(token));
        seller = makeAddr("seller");
        buyer = makeAddr("buyer");
    }

    function test_Constructor_AcceptsValidToken() public view {
        assertEq(address(escrow.token()), address(token));
    }

    function test_Constructor_RevertsOnZeroAddress() public {
        vm.expectRevert(Escrow.ZeroAddress.selector);
        new Escrow(address(0));
    }

    function test_Constructor_RevertsOnWalletAddress() public {
        address wallet = makeAddr("wallet");
        vm.expectRevert(Escrow.InvalidTokenAddress.selector);
        new Escrow(wallet);
    }

    function test_NextInvoiceId_StartsAtOne() public view {
        assertEq(escrow.nextInvoiceId(), 1);
    }

    function test_UninitializedInvoice_HasNoneStatus() public view {
        (,,, Escrow.InvoiceStatus status,,) = escrow.invoices(1);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.None));
    }

    function test_CreateInvoice_StoresFieldsAndIncrementsId() public {
        uint256 amount = 100e6;

        vm.prank(seller);
        uint256 invoiceId = escrow.createInvoice(buyer, amount);

        assertEq(invoiceId, 1);
        assertEq(escrow.nextInvoiceId(), 2);

        (
            address storedSeller,
            address storedBuyer,
            uint256 storedAmount,
            Escrow.InvoiceStatus status,
            uint256 createdAt,
            uint256 paidAt
        ) = escrow.invoices(invoiceId);

        assertEq(storedSeller, seller);
        assertEq(storedBuyer, buyer);
        assertEq(storedAmount, amount);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Created));
        assertEq(createdAt, block.timestamp);
        assertEq(paidAt, 0);
    }

    function test_CreateInvoice_EmitsInvoiceCreated() public {
        uint256 amount = 100e6;

        vm.expectEmit(true, true, true, true);
        emit Escrow.InvoiceCreated(1, seller, buyer, amount);

        vm.prank(seller);
        escrow.createInvoice(buyer, amount);
    }

    function test_CreateInvoice_AssignsSequentialIds() public {
        vm.prank(seller);
        uint256 firstId = escrow.createInvoice(buyer, 50e6);

        address otherBuyer = makeAddr("otherBuyer");
        vm.prank(seller);
        uint256 secondId = escrow.createInvoice(otherBuyer, 75e6);

        assertEq(firstId, 1);
        assertEq(secondId, 2);
        assertEq(escrow.nextInvoiceId(), 3);
    }

    function test_CreateInvoice_RevertsOnZeroBuyer() public {
        vm.prank(seller);
        vm.expectRevert(Escrow.InvalidBuyer.selector);
        escrow.createInvoice(address(0), 100e6);
    }

    function test_CreateInvoice_RevertsWhenBuyerIsSeller() public {
        vm.prank(seller);
        vm.expectRevert(Escrow.SelfInvoice.selector);
        escrow.createInvoice(seller, 100e6);
    }

    function test_CreateInvoice_RevertsOnZeroAmount() public {
        vm.prank(seller);
        vm.expectRevert(Escrow.InvalidAmount.selector);
        escrow.createInvoice(buyer, 0);
    }

    function test_PayInvoice_SetsPaidState() public {
        uint256 invoiceId = _createFundedInvoice();

        vm.prank(buyer);
        escrow.payInvoice(invoiceId);

        (
            address storedSeller,
            address storedBuyer,
            uint256 storedAmount,
            Escrow.InvoiceStatus status,
            uint256 createdAt,
            uint256 paidAt
        ) = escrow.invoices(invoiceId);

        assertEq(storedSeller, seller);
        assertEq(storedBuyer, buyer);
        assertEq(storedAmount, AMOUNT);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Paid));
        assertGt(createdAt, 0);
        assertEq(paidAt, block.timestamp);
        assertGe(paidAt, createdAt);
    }

    function test_PayInvoice_MovesTokensToEscrow() public {
        uint256 invoiceId = _createFundedInvoice();

        assertEq(token.balanceOf(buyer), AMOUNT);
        assertEq(token.balanceOf(address(escrow)), 0);

        vm.prank(buyer);
        escrow.payInvoice(invoiceId);

        assertEq(token.balanceOf(buyer), 0);
        assertEq(token.balanceOf(address(escrow)), AMOUNT);
        assertEq(token.allowance(buyer, address(escrow)), 0);
    }

    function test_PayInvoice_EmitsInvoicePaid() public {
        uint256 invoiceId = _createFundedInvoice();

        vm.expectEmit(true, true, true, true);
        emit Escrow.InvoicePaid(invoiceId, buyer, AMOUNT);

        vm.prank(buyer);
        escrow.payInvoice(invoiceId);
    }

    function test_PayInvoice_RevertsWhenCallerIsNotBuyer() public {
        uint256 invoiceId = _createFundedInvoice();

        vm.prank(seller);
        vm.expectRevert(Escrow.UnauthorizedPayer.selector);
        escrow.payInvoice(invoiceId);

        address other = makeAddr("other");
        token.mint(other, AMOUNT);
        vm.prank(other);
        token.approve(address(escrow), AMOUNT);

        vm.prank(other);
        vm.expectRevert(Escrow.UnauthorizedPayer.selector);
        escrow.payInvoice(invoiceId);
    }

    function test_PayInvoice_RevertsWhenInvoiceDoesNotExist() public {
        vm.prank(buyer);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.payInvoice(1);
    }

    function test_PayInvoice_RevertsWhenAlreadyPaid() public {
        uint256 invoiceId = _createFundedInvoice();

        vm.prank(buyer);
        escrow.payInvoice(invoiceId);

        token.mint(buyer, AMOUNT);
        vm.prank(buyer);
        token.approve(address(escrow), AMOUNT);

        vm.prank(buyer);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.payInvoice(invoiceId);
    }

    function test_PayInvoice_RevertsOnInsufficientBalance() public {
        uint256 invoiceId = _createInvoice();

        vm.prank(buyer);
        token.approve(address(escrow), AMOUNT);

        vm.prank(buyer);
        vm.expectRevert(abi.encodeWithSelector(IERC20Errors.ERC20InsufficientBalance.selector, buyer, 0, AMOUNT));
        escrow.payInvoice(invoiceId);
    }

    function test_PayInvoice_RollsBackStateWhenTransferFails() public {
        uint256 invoiceId = _createInvoice();

        vm.prank(buyer);
        token.approve(address(escrow), AMOUNT);

        vm.prank(buyer);
        vm.expectRevert(abi.encodeWithSelector(IERC20Errors.ERC20InsufficientBalance.selector, buyer, 0, AMOUNT));
        escrow.payInvoice(invoiceId);

        (,,, Escrow.InvoiceStatus status,, uint256 paidAt) = escrow.invoices(invoiceId);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Created));
        assertEq(paidAt, 0);
        assertEq(token.balanceOf(address(escrow)), 0);
    }

    function test_PayInvoice_RevertsOnInsufficientAllowance() public {
        uint256 invoiceId = _createInvoice();
        token.mint(buyer, AMOUNT);

        vm.prank(buyer);
        vm.expectRevert(
            abi.encodeWithSelector(IERC20Errors.ERC20InsufficientAllowance.selector, address(escrow), 0, AMOUNT)
        );
        escrow.payInvoice(invoiceId);
    }

    function _createInvoice() internal returns (uint256 invoiceId) {
        vm.prank(seller);
        invoiceId = escrow.createInvoice(buyer, AMOUNT);
    }

    function _createFundedInvoice() internal returns (uint256 invoiceId) {
        invoiceId = _createInvoice();
        token.mint(buyer, AMOUNT);
        vm.prank(buyer);
        token.approve(address(escrow), AMOUNT);
    }
}

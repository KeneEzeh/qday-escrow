// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test, stdStorage, StdStorage} from "forge-std/Test.sol";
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

contract TransferRejectingERC20 is ERC20 {
    bool public rejectTransfers;

    constructor() ERC20("Reject tUSD8", "tUSD8") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function setRejectTransfers(bool reject) external {
        rejectTransfers = reject;
    }

    function transfer(address to, uint256 value) public override returns (bool) {
        if (rejectTransfers) revert();
        return super.transfer(to, value);
    }
}

contract EscrowTest is Test {
    using stdStorage for StdStorage;

    uint256 internal constant AMOUNT = 100e6;
    uint256 internal constant PAYMENT_WINDOW = 7 days;
    uint256 internal constant CONFIRM_WINDOW = 7 days;

    MockERC20 internal token;
    Escrow internal escrow;
    address internal seller;
    address internal buyer;
    address internal resolver;

    function setUp() public {
        token = new MockERC20();
        seller = makeAddr("seller");
        buyer = makeAddr("buyer");
        resolver = makeAddr("resolver");
        escrow = new Escrow(address(token), resolver, PAYMENT_WINDOW, CONFIRM_WINDOW);
    }

    function test_Constructor_AcceptsValidToken() public view {
        assertEq(address(escrow.token()), address(token));
        assertEq(escrow.resolver(), resolver);
        assertEq(escrow.paymentWindow(), PAYMENT_WINDOW);
        assertEq(escrow.confirmWindow(), CONFIRM_WINDOW);
    }

    function test_Constructor_RevertsOnZeroAddress() public {
        vm.expectRevert(Escrow.ZeroAddress.selector);
        new Escrow(address(0), resolver, PAYMENT_WINDOW, CONFIRM_WINDOW);
    }

    function test_Constructor_RevertsOnWalletAddress() public {
        address wallet = makeAddr("wallet");
        vm.expectRevert(Escrow.InvalidTokenAddress.selector);
        new Escrow(wallet, resolver, PAYMENT_WINDOW, CONFIRM_WINDOW);
    }

    function test_Constructor_RevertsOnZeroResolver() public {
        vm.expectRevert(Escrow.InvalidResolver.selector);
        new Escrow(address(token), address(0), PAYMENT_WINDOW, CONFIRM_WINDOW);
    }

    function test_Constructor_RevertsOnZeroPaymentWindow() public {
        vm.expectRevert(Escrow.InvalidWindow.selector);
        new Escrow(address(token), resolver, 0, CONFIRM_WINDOW);
    }

    function test_Constructor_RevertsOnZeroConfirmWindow() public {
        vm.expectRevert(Escrow.InvalidWindow.selector);
        new Escrow(address(token), resolver, PAYMENT_WINDOW, 0);
    }

    function test_Constructor_RevertsOnPaymentWindowAboveMax() public {
        vm.expectRevert(Escrow.WindowTooLong.selector);
        new Escrow(address(token), resolver, 365 days + 1, CONFIRM_WINDOW);
    }

    function test_Constructor_RevertsOnConfirmWindowAboveMax() public {
        vm.expectRevert(Escrow.WindowTooLong.selector);
        new Escrow(address(token), resolver, PAYMENT_WINDOW, 365 days + 1);
    }

    function test_Constructor_AcceptsMaxWindows() public {
        Escrow bounded = new Escrow(address(token), resolver, 365 days, 365 days);
        assertEq(bounded.paymentWindow(), 365 days);
        assertEq(bounded.confirmWindow(), 365 days);
        assertEq(bounded.MAX_PAYMENT_WINDOW(), 365 days);
        assertEq(bounded.MAX_CONFIRM_WINDOW(), 365 days);
    }

    function test_InvoiceStatus_ExpiredIsLastValue() public pure {
        assertEq(uint256(Escrow.InvoiceStatus.None), 0);
        assertEq(uint256(Escrow.InvoiceStatus.Created), 1);
        assertEq(uint256(Escrow.InvoiceStatus.Paid), 2);
        assertEq(uint256(Escrow.InvoiceStatus.Released), 3);
        assertEq(uint256(Escrow.InvoiceStatus.Refunded), 4);
        assertEq(uint256(Escrow.InvoiceStatus.Disputed), 5);
        assertEq(uint256(Escrow.InvoiceStatus.Expired), 6);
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

    function test_CreateInvoice_RevertsWhenSellerIsResolver() public {
        vm.prank(resolver);
        vm.expectRevert(Escrow.ResolverCannotBeParty.selector);
        escrow.createInvoice(buyer, AMOUNT);
    }

    function test_CreateInvoice_RevertsWhenBuyerIsResolver() public {
        vm.prank(seller);
        vm.expectRevert(Escrow.ResolverCannotBeParty.selector);
        escrow.createInvoice(resolver, AMOUNT);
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

    function test_PayInvoice_SucceedsAtPayByMinusOne() public {
        uint256 invoiceId = _createFundedInvoice();
        uint256 payBy = _payBy(invoiceId);

        vm.warp(payBy - 1);
        vm.prank(buyer);
        escrow.payInvoice(invoiceId);

        (,,, Escrow.InvoiceStatus status,,) = escrow.invoices(invoiceId);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Paid));
    }

    function test_PayInvoice_RevertsAtPayBy() public {
        uint256 invoiceId = _createFundedInvoice();

        vm.warp(_payBy(invoiceId));
        vm.prank(buyer);
        vm.expectRevert(Escrow.PaymentWindowClosed.selector);
        escrow.payInvoice(invoiceId);
    }

    function test_PayInvoice_RevertsAfterPayBy() public {
        uint256 invoiceId = _createFundedInvoice();

        vm.warp(_payBy(invoiceId) + 1);
        vm.prank(buyer);
        vm.expectRevert(Escrow.PaymentWindowClosed.selector);
        escrow.payInvoice(invoiceId);
    }

    function test_PayInvoice_LatePaymentLeavesStateUnchanged() public {
        uint256 invoiceId = _createFundedInvoice();

        vm.warp(_payBy(invoiceId));
        vm.prank(buyer);
        vm.expectRevert(Escrow.PaymentWindowClosed.selector);
        escrow.payInvoice(invoiceId);

        (,,, Escrow.InvoiceStatus status,, uint256 paidAt) = escrow.invoices(invoiceId);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Created));
        assertEq(paidAt, 0);
        assertEq(token.balanceOf(address(escrow)), 0);
        assertEq(token.balanceOf(buyer), AMOUNT);
    }

    function test_ExpireInvoice_RevertsBeforeDeadline() public {
        uint256 invoiceId = _createInvoice();

        vm.warp(_payBy(invoiceId) - 1);
        vm.expectRevert(Escrow.PaymentWindowOpen.selector);
        escrow.expireInvoice(invoiceId);
    }

    function test_ExpireInvoice_SucceedsAtDeadline() public {
        uint256 invoiceId = _createInvoice();

        vm.warp(_payBy(invoiceId));
        escrow.expireInvoice(invoiceId);

        (,,, Escrow.InvoiceStatus status,,) = escrow.invoices(invoiceId);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Expired));
    }

    function test_ExpireInvoice_SucceedsAfterDeadline() public {
        uint256 invoiceId = _createInvoice();

        vm.warp(_payBy(invoiceId) + 1);
        escrow.expireInvoice(invoiceId);

        (,,, Escrow.InvoiceStatus status,,) = escrow.invoices(invoiceId);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Expired));
    }

    function test_ExpireInvoice_AnyoneCanExpire() public {
        uint256 invoiceId = _createInvoice();
        address stranger = makeAddr("stranger");

        vm.warp(_payBy(invoiceId));
        vm.prank(stranger);
        escrow.expireInvoice(invoiceId);

        (,,, Escrow.InvoiceStatus status,,) = escrow.invoices(invoiceId);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Expired));
    }

    function test_ExpireInvoice_EmitsInvoiceExpired() public {
        uint256 invoiceId = _createInvoice();

        vm.warp(_payBy(invoiceId));
        vm.expectEmit(true, false, false, true);
        emit Escrow.InvoiceExpired(invoiceId);
        escrow.expireInvoice(invoiceId);
    }

    function test_ExpireInvoice_DoesNotMoveTokens() public {
        uint256 invoiceId = _createFundedInvoice();

        vm.warp(_payBy(invoiceId));
        escrow.expireInvoice(invoiceId);

        assertEq(token.balanceOf(buyer), AMOUNT);
        assertEq(token.balanceOf(seller), 0);
        assertEq(token.balanceOf(address(escrow)), 0);
    }

    function test_ExpireInvoice_RevertsWhenAlreadyPaid() public {
        uint256 invoiceId = _createFundedInvoice();

        vm.prank(buyer);
        escrow.payInvoice(invoiceId);

        vm.warp(_payBy(invoiceId));
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.expireInvoice(invoiceId);
    }

    function test_ExpireInvoice_RevertsWhenAlreadyExpired() public {
        uint256 invoiceId = _createInvoice();

        vm.warp(_payBy(invoiceId));
        escrow.expireInvoice(invoiceId);

        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.expireInvoice(invoiceId);
    }

    function test_PayInvoice_RevertsWhenExpired() public {
        uint256 invoiceId = _createFundedInvoice();

        vm.warp(_payBy(invoiceId));
        escrow.expireInvoice(invoiceId);

        vm.prank(buyer);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.payInvoice(invoiceId);
    }

    function test_ConfirmDelivery_ReleasesFundsToSeller() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.prank(buyer);
        escrow.confirmDelivery(invoiceId);

        (address storedSeller, address storedBuyer, uint256 storedAmount, Escrow.InvoiceStatus status,,) =
            escrow.invoices(invoiceId);

        assertEq(storedSeller, seller);
        assertEq(storedBuyer, buyer);
        assertEq(storedAmount, AMOUNT);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Released));
        assertEq(token.balanceOf(seller), AMOUNT);
        assertEq(token.balanceOf(address(escrow)), 0);
        assertEq(token.balanceOf(buyer), 0);
    }

    function test_ConfirmDelivery_EmitsInvoiceReleased() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.expectEmit(true, true, false, true);
        emit Escrow.InvoiceReleased(invoiceId, seller, AMOUNT);

        vm.prank(buyer);
        escrow.confirmDelivery(invoiceId);
    }

    function test_ConfirmDelivery_RevertsWhenCallerIsSeller() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.prank(seller);
        vm.expectRevert(Escrow.UnauthorizedPayer.selector);
        escrow.confirmDelivery(invoiceId);
    }

    function test_ConfirmDelivery_RevertsWhenCallerIsUnrelated() public {
        uint256 invoiceId = _createPaidInvoice();
        address stranger = makeAddr("stranger");

        vm.prank(stranger);
        vm.expectRevert(Escrow.UnauthorizedPayer.selector);
        escrow.confirmDelivery(invoiceId);
    }

    function test_ConfirmDelivery_RevertsWhenInvoiceDoesNotExist() public {
        vm.prank(buyer);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.confirmDelivery(1);
    }

    function test_ConfirmDelivery_RevertsWhenNotPaid() public {
        uint256 createdId = _createInvoice();
        vm.prank(buyer);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.confirmDelivery(createdId);

        uint256 expiredId = _createInvoice();
        vm.warp(_payBy(expiredId));
        escrow.expireInvoice(expiredId);
        vm.prank(buyer);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.confirmDelivery(expiredId);
    }

    function test_ConfirmDelivery_SucceedsBeforeConfirmDeadline() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.warp(_confirmBy(invoiceId) - 1);
        vm.prank(buyer);
        escrow.confirmDelivery(invoiceId);

        (,,, Escrow.InvoiceStatus status,,) = escrow.invoices(invoiceId);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Released));
        assertEq(token.balanceOf(seller), AMOUNT);
    }

    function test_ConfirmDelivery_SucceedsAtConfirmDeadline() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.warp(_confirmBy(invoiceId));
        vm.prank(buyer);
        escrow.confirmDelivery(invoiceId);

        (,,, Escrow.InvoiceStatus status,,) = escrow.invoices(invoiceId);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Released));
        assertEq(token.balanceOf(seller), AMOUNT);
    }

    function test_ConfirmDelivery_SucceedsAfterConfirmDeadline() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.warp(_confirmBy(invoiceId) + 1);
        vm.prank(buyer);
        escrow.confirmDelivery(invoiceId);

        (,,, Escrow.InvoiceStatus status,,) = escrow.invoices(invoiceId);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Released));
        assertEq(token.balanceOf(seller), AMOUNT);
    }

    function test_ConfirmDelivery_RollsBackStateWhenTransferFails() public {
        TransferRejectingERC20 rejectingToken = new TransferRejectingERC20();
        Escrow rejectingEscrow = new Escrow(address(rejectingToken), resolver, PAYMENT_WINDOW, CONFIRM_WINDOW);

        vm.prank(seller);
        uint256 invoiceId = rejectingEscrow.createInvoice(buyer, AMOUNT);

        rejectingToken.mint(buyer, AMOUNT);
        vm.prank(buyer);
        rejectingToken.approve(address(rejectingEscrow), AMOUNT);
        vm.prank(buyer);
        rejectingEscrow.payInvoice(invoiceId);

        rejectingToken.setRejectTransfers(true);

        vm.prank(buyer);
        vm.expectRevert();
        rejectingEscrow.confirmDelivery(invoiceId);

        (,,, Escrow.InvoiceStatus status,,) = rejectingEscrow.invoices(invoiceId);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Paid));
        assertEq(rejectingToken.balanceOf(address(rejectingEscrow)), AMOUNT);
        assertEq(rejectingToken.balanceOf(buyer), 0);
        assertEq(rejectingToken.balanceOf(seller), 0);

        rejectingToken.setRejectTransfers(false);

        vm.prank(buyer);
        rejectingEscrow.confirmDelivery(invoiceId);

        (,,, Escrow.InvoiceStatus statusAfter,,) = rejectingEscrow.invoices(invoiceId);
        assertEq(uint256(statusAfter), uint256(Escrow.InvoiceStatus.Released));
        assertEq(rejectingToken.balanceOf(address(rejectingEscrow)), 0);
        assertEq(rejectingToken.balanceOf(seller), AMOUNT);
        assertEq(rejectingToken.balanceOf(buyer), 0);
    }

    function test_ClaimRelease_RevertsBeforeConfirmDeadline() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.warp(_confirmBy(invoiceId) - 1);
        vm.prank(seller);
        vm.expectRevert(Escrow.ConfirmWindowOpen.selector);
        escrow.claimRelease(invoiceId);

        (,,, Escrow.InvoiceStatus status,,) = escrow.invoices(invoiceId);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Paid));
        assertEq(token.balanceOf(address(escrow)), AMOUNT);
    }

    function test_ClaimRelease_SucceedsAtConfirmDeadline() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.warp(_confirmBy(invoiceId));
        vm.prank(seller);
        escrow.claimRelease(invoiceId);

        (,,, Escrow.InvoiceStatus status,,) = escrow.invoices(invoiceId);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Released));
        assertEq(token.balanceOf(seller), AMOUNT);
        assertEq(token.balanceOf(address(escrow)), 0);
    }

    function test_ClaimRelease_SucceedsAfterConfirmDeadline() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.warp(_confirmBy(invoiceId) + 1);
        vm.prank(seller);
        escrow.claimRelease(invoiceId);

        (,,, Escrow.InvoiceStatus status,,) = escrow.invoices(invoiceId);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Released));
        assertEq(token.balanceOf(seller), AMOUNT);
        assertEq(token.balanceOf(address(escrow)), 0);
    }

    function test_ClaimRelease_RollsBackStateWhenTransferFails() public {
        TransferRejectingERC20 rejectingToken = new TransferRejectingERC20();
        Escrow rejectingEscrow = new Escrow(address(rejectingToken), resolver, PAYMENT_WINDOW, CONFIRM_WINDOW);

        vm.prank(seller);
        uint256 invoiceId = rejectingEscrow.createInvoice(buyer, AMOUNT);

        rejectingToken.mint(buyer, AMOUNT);
        vm.prank(buyer);
        rejectingToken.approve(address(rejectingEscrow), AMOUNT);
        vm.prank(buyer);
        rejectingEscrow.payInvoice(invoiceId);

        (,,,,, uint256 paidAt) = rejectingEscrow.invoices(invoiceId);
        vm.warp(paidAt + CONFIRM_WINDOW);

        rejectingToken.setRejectTransfers(true);

        vm.prank(seller);
        vm.expectRevert();
        rejectingEscrow.claimRelease(invoiceId);

        (,,, Escrow.InvoiceStatus status,,) = rejectingEscrow.invoices(invoiceId);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Paid));
        assertEq(rejectingToken.balanceOf(address(rejectingEscrow)), AMOUNT);
        assertEq(rejectingToken.balanceOf(buyer), 0);
        assertEq(rejectingToken.balanceOf(seller), 0);

        rejectingToken.setRejectTransfers(false);

        vm.prank(seller);
        rejectingEscrow.claimRelease(invoiceId);

        (,,, Escrow.InvoiceStatus statusAfter,,) = rejectingEscrow.invoices(invoiceId);
        assertEq(uint256(statusAfter), uint256(Escrow.InvoiceStatus.Released));
        assertEq(rejectingToken.balanceOf(address(rejectingEscrow)), 0);
        assertEq(rejectingToken.balanceOf(seller), AMOUNT);
        assertEq(rejectingToken.balanceOf(buyer), 0);
    }

    function test_ClaimRelease_EmitsInvoiceReleased() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.warp(_confirmBy(invoiceId));
        vm.expectEmit(true, true, false, true);
        emit Escrow.InvoiceReleased(invoiceId, seller, AMOUNT);

        vm.prank(seller);
        escrow.claimRelease(invoiceId);
    }

    function test_ClaimRelease_RevertsWhenCallerIsBuyer() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.warp(_confirmBy(invoiceId));
        vm.prank(buyer);
        vm.expectRevert(Escrow.UnauthorizedPayer.selector);
        escrow.claimRelease(invoiceId);
    }

    function test_ClaimRelease_RevertsWhenCallerIsUnrelated() public {
        uint256 invoiceId = _createPaidInvoice();
        address stranger = makeAddr("stranger");

        vm.warp(_confirmBy(invoiceId));
        vm.prank(stranger);
        vm.expectRevert(Escrow.UnauthorizedPayer.selector);
        escrow.claimRelease(invoiceId);
    }

    function test_ClaimRelease_RevertsWhenInvoiceDoesNotExist() public {
        vm.prank(seller);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.claimRelease(1);
    }

    function test_ClaimRelease_RevertsWhenNotPaid() public {
        uint256 createdId = _createInvoice();
        vm.prank(seller);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.claimRelease(createdId);

        uint256 expiredId = _createInvoice();
        vm.warp(_payBy(expiredId));
        escrow.expireInvoice(expiredId);
        vm.prank(seller);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.claimRelease(expiredId);
    }

    function test_ClaimRelease_RevertsAfterConfirmDelivery() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.prank(buyer);
        escrow.confirmDelivery(invoiceId);

        vm.warp(_confirmBy(invoiceId));
        vm.prank(seller);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.claimRelease(invoiceId);

        assertEq(token.balanceOf(seller), AMOUNT);
        assertEq(token.balanceOf(address(escrow)), 0);
    }

    function test_ConfirmDelivery_RevertsAfterClaimRelease() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.warp(_confirmBy(invoiceId));
        vm.prank(seller);
        escrow.claimRelease(invoiceId);

        vm.prank(buyer);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.confirmDelivery(invoiceId);

        assertEq(token.balanceOf(seller), AMOUNT);
        assertEq(token.balanceOf(address(escrow)), 0);
    }

    function test_RefundBySeller_ReturnsTokensToBuyer() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.prank(seller);
        escrow.refundBySeller(invoiceId);

        (address storedSeller, address storedBuyer, uint256 storedAmount, Escrow.InvoiceStatus status,,) =
            escrow.invoices(invoiceId);

        assertEq(storedSeller, seller);
        assertEq(storedBuyer, buyer);
        assertEq(storedAmount, AMOUNT);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Refunded));
        assertEq(token.balanceOf(buyer), AMOUNT);
        assertEq(token.balanceOf(seller), 0);
        assertEq(token.balanceOf(address(escrow)), 0);
    }

    function test_RefundBySeller_EmitsInvoiceRefunded() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.expectEmit(true, true, false, true);
        emit Escrow.InvoiceRefunded(invoiceId, buyer, AMOUNT);

        vm.prank(seller);
        escrow.refundBySeller(invoiceId);
    }

    function test_RefundBySeller_RevertsWhenCallerIsBuyer() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.prank(buyer);
        vm.expectRevert(Escrow.UnauthorizedPayer.selector);
        escrow.refundBySeller(invoiceId);
    }

    function test_RefundBySeller_RevertsWhenCallerIsUnrelated() public {
        uint256 invoiceId = _createPaidInvoice();
        address stranger = makeAddr("stranger");

        vm.prank(stranger);
        vm.expectRevert(Escrow.UnauthorizedPayer.selector);
        escrow.refundBySeller(invoiceId);
    }

    function test_RefundBySeller_RevertsWhenInvoiceDoesNotExist() public {
        vm.prank(seller);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.refundBySeller(1);
    }

    function test_RefundBySeller_RevertsWhenCreated() public {
        uint256 invoiceId = _createInvoice();

        vm.prank(seller);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.refundBySeller(invoiceId);
    }

    function test_RefundBySeller_RevertsWhenReleased() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.prank(buyer);
        escrow.confirmDelivery(invoiceId);

        vm.prank(seller);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.refundBySeller(invoiceId);
    }

    function test_RefundBySeller_RevertsWhenAlreadyRefunded() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.prank(seller);
        escrow.refundBySeller(invoiceId);

        vm.prank(seller);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.refundBySeller(invoiceId);
    }

    function test_RefundBySeller_RevertsWhenDisputed() public {
        uint256 invoiceId = _createPaidInvoice();
        _setInvoiceStatus(invoiceId, Escrow.InvoiceStatus.Disputed);

        vm.prank(seller);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.refundBySeller(invoiceId);
    }

    function test_RefundBySeller_RevertsWhenExpired() public {
        uint256 invoiceId = _createInvoice();
        vm.warp(_payBy(invoiceId));
        escrow.expireInvoice(invoiceId);

        vm.prank(seller);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.refundBySeller(invoiceId);
    }

    function test_RefundBySeller_SucceedsAtConfirmByMinusOne() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.warp(_confirmBy(invoiceId) - 1);
        vm.prank(seller);
        escrow.refundBySeller(invoiceId);

        (,,, Escrow.InvoiceStatus status,,) = escrow.invoices(invoiceId);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Refunded));
        assertEq(token.balanceOf(buyer), AMOUNT);
        assertEq(token.balanceOf(address(escrow)), 0);
    }

    function test_RefundBySeller_RevertsAtConfirmDeadline() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.warp(_confirmBy(invoiceId));
        vm.prank(seller);
        vm.expectRevert(Escrow.ConfirmWindowClosed.selector);
        escrow.refundBySeller(invoiceId);

        (,,, Escrow.InvoiceStatus status,,) = escrow.invoices(invoiceId);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Paid));
        assertEq(token.balanceOf(address(escrow)), AMOUNT);
    }

    function test_RefundBySeller_RevertsAfterConfirmDeadline() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.warp(_confirmBy(invoiceId) + 1);
        vm.prank(seller);
        vm.expectRevert(Escrow.ConfirmWindowClosed.selector);
        escrow.refundBySeller(invoiceId);
    }

    function test_RefundBySeller_RollsBackStateWhenTransferFails() public {
        TransferRejectingERC20 rejectingToken = new TransferRejectingERC20();
        Escrow rejectingEscrow = new Escrow(address(rejectingToken), resolver, PAYMENT_WINDOW, CONFIRM_WINDOW);

        vm.prank(seller);
        uint256 invoiceId = rejectingEscrow.createInvoice(buyer, AMOUNT);

        rejectingToken.mint(buyer, AMOUNT);
        vm.prank(buyer);
        rejectingToken.approve(address(rejectingEscrow), AMOUNT);
        vm.prank(buyer);
        rejectingEscrow.payInvoice(invoiceId);

        rejectingToken.setRejectTransfers(true);

        vm.prank(seller);
        vm.expectRevert();
        rejectingEscrow.refundBySeller(invoiceId);

        (,,, Escrow.InvoiceStatus status,,) = rejectingEscrow.invoices(invoiceId);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Paid));
        assertEq(rejectingToken.balanceOf(address(rejectingEscrow)), AMOUNT);
        assertEq(rejectingToken.balanceOf(buyer), 0);
    }

    function test_RefundBySeller_CannotBeReleasedOrRefundedAgain() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.prank(seller);
        escrow.refundBySeller(invoiceId);

        vm.prank(buyer);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.confirmDelivery(invoiceId);

        vm.warp(_confirmBy(invoiceId));
        vm.prank(seller);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.claimRelease(invoiceId);

        vm.prank(seller);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.refundBySeller(invoiceId);

        assertEq(token.balanceOf(buyer), AMOUNT);
        assertEq(token.balanceOf(seller), 0);
        assertEq(token.balanceOf(address(escrow)), 0);
    }

    function test_RaiseDispute_BuyerCanRaise() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.prank(buyer);
        escrow.raiseDispute(invoiceId);

        (,,, Escrow.InvoiceStatus status,,) = escrow.invoices(invoiceId);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Disputed));
        assertEq(token.balanceOf(address(escrow)), AMOUNT);
    }

    function test_RaiseDispute_SellerCanRaise() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.prank(seller);
        escrow.raiseDispute(invoiceId);

        (,,, Escrow.InvoiceStatus status,,) = escrow.invoices(invoiceId);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Disputed));
        assertEq(token.balanceOf(address(escrow)), AMOUNT);
    }

    function test_RaiseDispute_EmitsInvoiceDisputed() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.expectEmit(true, false, false, true);
        emit Escrow.InvoiceDisputed(invoiceId);

        vm.prank(buyer);
        escrow.raiseDispute(invoiceId);
    }

    function test_RaiseDispute_RevertsWhenCallerIsUnrelated() public {
        uint256 invoiceId = _createPaidInvoice();
        address stranger = makeAddr("stranger");

        vm.prank(stranger);
        vm.expectRevert(Escrow.Unauthorized.selector);
        escrow.raiseDispute(invoiceId);
    }

    function test_RaiseDispute_RevertsWhenCallerIsResolver() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.prank(resolver);
        vm.expectRevert(Escrow.Unauthorized.selector);
        escrow.raiseDispute(invoiceId);
    }

    function test_RaiseDispute_RevertsWhenInvoiceDoesNotExist() public {
        vm.prank(buyer);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.raiseDispute(1);
    }

    function test_RaiseDispute_RevertsWhenNotPaid() public {
        uint256 createdId = _createInvoice();
        vm.prank(buyer);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.raiseDispute(createdId);

        uint256 expiredId = _createInvoice();
        vm.warp(_payBy(expiredId));
        escrow.expireInvoice(expiredId);
        vm.prank(seller);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.raiseDispute(expiredId);

        uint256 releasedId = _createPaidInvoice();
        vm.prank(buyer);
        escrow.confirmDelivery(releasedId);
        vm.prank(buyer);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.raiseDispute(releasedId);

        uint256 refundedId = _createPaidInvoice();
        vm.prank(seller);
        escrow.refundBySeller(refundedId);
        vm.prank(seller);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.raiseDispute(refundedId);
    }

    function test_RaiseDispute_SucceedsAtConfirmByMinusOne() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.warp(_confirmBy(invoiceId) - 1);
        vm.prank(buyer);
        escrow.raiseDispute(invoiceId);

        (,,, Escrow.InvoiceStatus status,,) = escrow.invoices(invoiceId);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Disputed));
    }

    function test_RaiseDispute_RevertsAtConfirmDeadline() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.warp(_confirmBy(invoiceId));
        vm.prank(buyer);
        vm.expectRevert(Escrow.ConfirmWindowClosed.selector);
        escrow.raiseDispute(invoiceId);
    }

    function test_RaiseDispute_RevertsAfterConfirmDeadline() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.warp(_confirmBy(invoiceId) + 1);
        vm.prank(seller);
        vm.expectRevert(Escrow.ConfirmWindowClosed.selector);
        escrow.raiseDispute(invoiceId);
    }

    function test_RaiseDispute_DoesNotMoveTokens() public {
        uint256 invoiceId = _createPaidInvoice();

        vm.prank(buyer);
        escrow.raiseDispute(invoiceId);

        assertEq(token.balanceOf(address(escrow)), AMOUNT);
        assertEq(token.balanceOf(buyer), 0);
        assertEq(token.balanceOf(seller), 0);
    }

    function test_ResolveDispute_RevertsWhenCallerIsNotResolver() public {
        uint256 invoiceId = _createDisputedInvoice();

        vm.prank(buyer);
        vm.expectRevert(Escrow.UnauthorizedResolver.selector);
        escrow.resolveDispute(invoiceId, true);

        vm.prank(seller);
        vm.expectRevert(Escrow.UnauthorizedResolver.selector);
        escrow.resolveDispute(invoiceId, false);

        address stranger = makeAddr("stranger");
        vm.prank(stranger);
        vm.expectRevert(Escrow.UnauthorizedResolver.selector);
        escrow.resolveDispute(invoiceId, true);
    }

    function test_ResolveDispute_RevertsWhenInvoiceDoesNotExist() public {
        vm.prank(resolver);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.resolveDispute(1, true);
    }

    function test_ResolveDispute_RevertsWhenNotDisputed() public {
        uint256 paidId = _createPaidInvoice();
        vm.prank(resolver);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.resolveDispute(paidId, true);

        uint256 createdId = _createInvoice();
        vm.prank(resolver);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.resolveDispute(createdId, false);
    }

    function test_ResolveDispute_ReleaseToSeller() public {
        uint256 invoiceId = _createDisputedInvoice();

        vm.prank(resolver);
        escrow.resolveDispute(invoiceId, true);

        (,,, Escrow.InvoiceStatus status,,) = escrow.invoices(invoiceId);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Released));
        assertEq(token.balanceOf(seller), AMOUNT);
        assertEq(token.balanceOf(buyer), 0);
        assertEq(token.balanceOf(address(escrow)), 0);
    }

    function test_ResolveDispute_RefundToBuyer() public {
        uint256 invoiceId = _createDisputedInvoice();

        vm.prank(resolver);
        escrow.resolveDispute(invoiceId, false);

        (,,, Escrow.InvoiceStatus status,,) = escrow.invoices(invoiceId);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Refunded));
        assertEq(token.balanceOf(buyer), AMOUNT);
        assertEq(token.balanceOf(seller), 0);
        assertEq(token.balanceOf(address(escrow)), 0);
    }

    function test_ResolveDispute_EmitsInvoiceReleased() public {
        uint256 invoiceId = _createDisputedInvoice();

        vm.expectEmit(true, true, false, true);
        emit Escrow.InvoiceReleased(invoiceId, seller, AMOUNT);

        vm.prank(resolver);
        escrow.resolveDispute(invoiceId, true);
    }

    function test_ResolveDispute_EmitsInvoiceRefunded() public {
        uint256 invoiceId = _createDisputedInvoice();

        vm.expectEmit(true, true, false, true);
        emit Escrow.InvoiceRefunded(invoiceId, buyer, AMOUNT);

        vm.prank(resolver);
        escrow.resolveDispute(invoiceId, false);
    }

    function test_ResolveDispute_RollsBackStateWhenTransferFails() public {
        TransferRejectingERC20 rejectingToken = new TransferRejectingERC20();
        Escrow rejectingEscrow = new Escrow(address(rejectingToken), resolver, PAYMENT_WINDOW, CONFIRM_WINDOW);

        vm.prank(seller);
        uint256 invoiceId = rejectingEscrow.createInvoice(buyer, AMOUNT);
        rejectingToken.mint(buyer, AMOUNT);
        vm.prank(buyer);
        rejectingToken.approve(address(rejectingEscrow), AMOUNT);
        vm.prank(buyer);
        rejectingEscrow.payInvoice(invoiceId);
        vm.prank(buyer);
        rejectingEscrow.raiseDispute(invoiceId);

        rejectingToken.setRejectTransfers(true);

        vm.prank(resolver);
        vm.expectRevert();
        rejectingEscrow.resolveDispute(invoiceId, true);

        (,,, Escrow.InvoiceStatus status,,) = rejectingEscrow.invoices(invoiceId);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Disputed));
        assertEq(rejectingToken.balanceOf(address(rejectingEscrow)), AMOUNT);
    }

    function test_ResolveDispute_RollsBackStateWhenRefundTransferFails() public {
        TransferRejectingERC20 rejectingToken = new TransferRejectingERC20();
        Escrow rejectingEscrow = new Escrow(address(rejectingToken), resolver, PAYMENT_WINDOW, CONFIRM_WINDOW);

        vm.prank(seller);
        uint256 invoiceId = rejectingEscrow.createInvoice(buyer, AMOUNT);
        rejectingToken.mint(buyer, AMOUNT);
        vm.prank(buyer);
        rejectingToken.approve(address(rejectingEscrow), AMOUNT);
        vm.prank(buyer);
        rejectingEscrow.payInvoice(invoiceId);
        vm.prank(buyer);
        rejectingEscrow.raiseDispute(invoiceId);

        rejectingToken.setRejectTransfers(true);

        vm.prank(resolver);
        vm.expectRevert();
        rejectingEscrow.resolveDispute(invoiceId, false);

        (,,, Escrow.InvoiceStatus status,,) = rejectingEscrow.invoices(invoiceId);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Disputed));
        assertEq(rejectingToken.balanceOf(address(rejectingEscrow)), AMOUNT);
        assertEq(rejectingToken.balanceOf(buyer), 0);
        assertEq(rejectingToken.balanceOf(seller), 0);
    }

    function test_ResolveDispute_CannotResolveAgain() public {
        uint256 invoiceId = _createDisputedInvoice();

        vm.prank(resolver);
        escrow.resolveDispute(invoiceId, true);

        vm.prank(resolver);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.resolveDispute(invoiceId, false);

        assertEq(token.balanceOf(seller), AMOUNT);
        assertEq(token.balanceOf(address(escrow)), 0);
    }

    function test_DisputedInvoice_CannotUseOrdinaryReleaseOrRefund() public {
        uint256 invoiceId = _createDisputedInvoice();

        vm.prank(buyer);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.confirmDelivery(invoiceId);

        vm.prank(seller);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.refundBySeller(invoiceId);

        vm.warp(_confirmBy(invoiceId));
        vm.prank(seller);
        vm.expectRevert(Escrow.InvalidInvoice.selector);
        escrow.claimRelease(invoiceId);

        (,,, Escrow.InvoiceStatus status,,) = escrow.invoices(invoiceId);
        assertEq(uint256(status), uint256(Escrow.InvoiceStatus.Disputed));
        assertEq(token.balanceOf(address(escrow)), AMOUNT);
    }

    function test_MultipleInvoices_EscrowHoldsSumOfPaidAmounts() public {
        uint256 amountA = 40e6;
        uint256 amountB = 75e6;
        address buyerB = makeAddr("buyerB");

        uint256 idA = _createPaidInvoiceFor(buyer, amountA);
        uint256 idB = _createPaidInvoiceFor(buyerB, amountB);

        (,, uint256 storedA, Escrow.InvoiceStatus statusA,,) = escrow.invoices(idA);
        (,, uint256 storedB, Escrow.InvoiceStatus statusB,,) = escrow.invoices(idB);

        assertEq(uint256(statusA), uint256(Escrow.InvoiceStatus.Paid));
        assertEq(uint256(statusB), uint256(Escrow.InvoiceStatus.Paid));
        assertEq(storedA, amountA);
        assertEq(storedB, amountB);
        assertEq(token.balanceOf(address(escrow)), amountA + amountB);
    }

    function test_MultipleInvoices_RefundOneLeavesOtherPaidAndBacked() public {
        uint256 amountA = 40e6;
        uint256 amountB = 75e6;
        address buyerB = makeAddr("buyerB");

        uint256 idA = _createPaidInvoiceFor(buyer, amountA);
        uint256 idB = _createPaidInvoiceFor(buyerB, amountB);

        vm.prank(seller);
        escrow.refundBySeller(idA);

        (,, uint256 storedA, Escrow.InvoiceStatus statusA,,) = escrow.invoices(idA);
        (,, uint256 storedB, Escrow.InvoiceStatus statusB,,) = escrow.invoices(idB);

        assertEq(uint256(statusA), uint256(Escrow.InvoiceStatus.Refunded));
        assertEq(uint256(statusB), uint256(Escrow.InvoiceStatus.Paid));
        assertEq(storedA, amountA);
        assertEq(storedB, amountB);
        assertEq(token.balanceOf(buyer), amountA);
        assertEq(token.balanceOf(buyerB), 0);
        assertEq(token.balanceOf(address(escrow)), amountB);
    }

    function test_MultipleInvoices_ReleaseOneLeavesOtherFundsIntact() public {
        uint256 amountA = 40e6;
        uint256 amountB = 75e6;
        address buyerB = makeAddr("buyerB");

        uint256 idA = _createPaidInvoiceFor(buyer, amountA);
        uint256 idB = _createPaidInvoiceFor(buyerB, amountB);

        vm.prank(buyerB);
        escrow.confirmDelivery(idB);

        (,, uint256 storedA, Escrow.InvoiceStatus statusA,,) = escrow.invoices(idA);
        (,, uint256 storedB, Escrow.InvoiceStatus statusB,,) = escrow.invoices(idB);

        assertEq(uint256(statusA), uint256(Escrow.InvoiceStatus.Paid));
        assertEq(uint256(statusB), uint256(Escrow.InvoiceStatus.Released));
        assertEq(storedA, amountA);
        assertEq(storedB, amountB);
        assertEq(token.balanceOf(seller), amountB);
        assertEq(token.balanceOf(address(escrow)), amountA);
        assertEq(token.balanceOf(buyer), 0);
        assertEq(token.balanceOf(buyerB), 0);
    }

    function test_MultipleInvoices_ResolveOneDisputeLeavesOtherDisputed() public {
        uint256 amountA = 40e6;
        uint256 amountB = 75e6;
        address buyerB = makeAddr("buyerB");

        uint256 idA = _createPaidInvoiceFor(buyer, amountA);
        uint256 idB = _createPaidInvoiceFor(buyerB, amountB);

        vm.prank(buyer);
        escrow.raiseDispute(idA);
        vm.prank(seller);
        escrow.raiseDispute(idB);

        vm.prank(resolver);
        escrow.resolveDispute(idA, true);

        (,, uint256 storedA, Escrow.InvoiceStatus statusA,,) = escrow.invoices(idA);
        (,, uint256 storedB, Escrow.InvoiceStatus statusB,,) = escrow.invoices(idB);

        assertEq(uint256(statusA), uint256(Escrow.InvoiceStatus.Released));
        assertEq(uint256(statusB), uint256(Escrow.InvoiceStatus.Disputed));
        assertEq(storedA, amountA);
        assertEq(storedB, amountB);
        assertEq(token.balanceOf(seller), amountA);
        assertEq(token.balanceOf(address(escrow)), amountB);
        assertEq(token.balanceOf(buyerB), 0);
    }

    function test_MultipleInvoices_SettlePaidDoesNotAffectDisputed() public {
        uint256 amountPaid = 40e6;
        uint256 amountDisputed = 75e6;
        address buyerB = makeAddr("buyerB");

        uint256 paidId = _createPaidInvoiceFor(buyer, amountPaid);
        uint256 disputedId = _createPaidInvoiceFor(buyerB, amountDisputed);

        vm.prank(buyerB);
        escrow.raiseDispute(disputedId);

        vm.prank(buyer);
        escrow.confirmDelivery(paidId);

        (,,, Escrow.InvoiceStatus paidStatus,,) = escrow.invoices(paidId);
        (,, uint256 storedDisputed, Escrow.InvoiceStatus disputedStatus,,) = escrow.invoices(disputedId);

        assertEq(uint256(paidStatus), uint256(Escrow.InvoiceStatus.Released));
        assertEq(uint256(disputedStatus), uint256(Escrow.InvoiceStatus.Disputed));
        assertEq(storedDisputed, amountDisputed);
        assertEq(token.balanceOf(seller), amountPaid);
        assertEq(token.balanceOf(address(escrow)), amountDisputed);

        vm.prank(resolver);
        escrow.resolveDispute(disputedId, false);

        (,,, Escrow.InvoiceStatus paidStatusAfter,,) = escrow.invoices(paidId);
        (,,, Escrow.InvoiceStatus disputedStatusAfter,,) = escrow.invoices(disputedId);

        assertEq(uint256(paidStatusAfter), uint256(Escrow.InvoiceStatus.Released));
        assertEq(uint256(disputedStatusAfter), uint256(Escrow.InvoiceStatus.Refunded));
        assertEq(token.balanceOf(seller), amountPaid);
        assertEq(token.balanceOf(buyerB), amountDisputed);
        assertEq(token.balanceOf(address(escrow)), 0);
    }

    function _payBy(uint256 invoiceId) internal view returns (uint256) {
        (,,,, uint256 createdAt,) = escrow.invoices(invoiceId);
        return createdAt + PAYMENT_WINDOW;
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

    function _createPaidInvoice() internal returns (uint256 invoiceId) {
        invoiceId = _createFundedInvoice();
        vm.prank(buyer);
        escrow.payInvoice(invoiceId);
    }

    function _createPaidInvoiceFor(address invoiceBuyer, uint256 amount) internal returns (uint256 invoiceId) {
        vm.prank(seller);
        invoiceId = escrow.createInvoice(invoiceBuyer, amount);
        token.mint(invoiceBuyer, amount);
        vm.prank(invoiceBuyer);
        token.approve(address(escrow), amount);
        vm.prank(invoiceBuyer);
        escrow.payInvoice(invoiceId);
    }

    function _createDisputedInvoice() internal returns (uint256 invoiceId) {
        invoiceId = _createPaidInvoice();
        vm.prank(buyer);
        escrow.raiseDispute(invoiceId);
    }

    function _confirmBy(uint256 invoiceId) internal view returns (uint256) {
        (,,,,, uint256 paidAt) = escrow.invoices(invoiceId);
        return paidAt + CONFIRM_WINDOW;
    }

    function _setInvoiceStatus(uint256 invoiceId, Escrow.InvoiceStatus status) internal {
        stdstore.target(address(escrow))
            .sig("invoices(uint256)")
            .with_key(invoiceId)
            .depth(3)
            .checked_write(uint256(status));
    }
}
